use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RefKind {
    Head,
    LocalBranch,
    RemoteBranch,
    Tag,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitRefBadge {
    pub name: String,
    pub kind: RefKind,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub from_lane: usize,
    pub to_lane: usize,
    pub color_index: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphNodeLayout {
    pub lane: usize,
    pub color_index: usize,
    pub active_lane_count: usize,
    /// Straight pass-through lanes active at this commit row.
    pub pass_through_lanes: Vec<(usize, usize)>,
    /// Connections from this commit row to the next commit row below it.
    pub edges_to_next_row: Vec<GraphEdge>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitGraphRow {
    pub oid: String,
    pub short_oid: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    pub author_timestamp: i64,
    pub subject: String,
    pub refs: Vec<CommitRefBadge>,
    pub graph: GraphNodeLayout,
}

/// Format string passed to `git log --topo-order -z --pretty=format:...`
/// Fields separated by `\x1f` (ASCII Unit Separator), records separated by `\0` via `-z`.
pub const GIT_LOG_FORMAT: &str = "%H%x1f%h%x1f%P%x1f%an%x1f%ae%x1f%at%x1f%D%x1f%s";

pub fn parse_log_and_layout_graph(raw: &[u8]) -> Vec<CommitGraphRow> {
    let mut raw_commits = Vec::new();

    for record in raw.split(|b| *b == 0) {
        if record.is_empty() {
            continue;
        }
        let text = String::from_utf8_lossy(record);
        let fields: Vec<&str> = text.split('\x1f').collect();
        if fields.len() < 8 {
            continue;
        }

        let oid = fields[0].trim().to_string();
        let short_oid = fields[1].trim().to_string();
        let parents: Vec<String> = fields[2]
            .split_whitespace()
            .filter(|s| !s.is_empty())
            .map(ToString::to_string)
            .collect();
        let author_name = fields[3].to_string();
        let author_email = fields[4].to_string();
        let author_timestamp = fields[5].parse::<i64>().unwrap_or(0);
        let refs = parse_decorations(fields[6]);
        let subject = fields[7].to_string();

        raw_commits.push((
            oid,
            short_oid,
            parents,
            author_name,
            author_email,
            author_timestamp,
            refs,
            subject,
        ));
    }

    allocate_swimlanes(raw_commits)
}

#[derive(Clone)]
struct LaneSlot {
    expected_oid: String,
    color_index: usize,
}

/// Topological swimlane allocator (SourceTree / GitKraken style):
/// Assigns each commit to a horizontal column (`lane`), reuses freed lanes when branches merge,
/// and emits exact `(from_lane -> to_lane)` edges for HTML5 Canvas Bezier rendering.
fn allocate_swimlanes(
    commits: Vec<(
        String,
        String,
        Vec<String>,
        String,
        String,
        i64,
        Vec<CommitRefBadge>,
        String,
    )>,
) -> Vec<CommitGraphRow> {
    let mut lanes: Vec<Option<LaneSlot>> = Vec::new();
    let mut next_color: usize = 0;
    let mut rows = Vec::with_capacity(commits.len());

    for (oid, short_oid, parents, author_name, author_email, author_timestamp, refs, subject) in
        commits
    {
        // 1. Find all lanes currently waiting for `oid`
        let matching_lanes: Vec<usize> = lanes
            .iter()
            .enumerate()
            .filter_map(|(idx, slot)| {
                slot.as_ref()
                    .and_then(|s| (s.expected_oid == oid).then_some(idx))
            })
            .collect();

        // Choose primary lane for this commit node (leftmost matching lane, or allocate a free slot)
        let (commit_lane, commit_color) = if let Some(&primary) = matching_lanes.first() {
            let color = lanes[primary].as_ref().map(|s| s.color_index).unwrap_or(0);
            (primary, color)
        } else {
            let color = next_color;
            next_color = (next_color + 1) % 8;
            let lane_idx = find_or_push_empty_lane(&mut lanes);
            lanes[lane_idx] = Some(LaneSlot {
                expected_oid: oid.clone(),
                color_index: color,
            });
            (lane_idx, color)
        };

        // Record pass-through lanes that are active on this row and NOT converging on `oid`
        let pass_through_lanes: Vec<(usize, usize)> = lanes
            .iter()
            .enumerate()
            .filter_map(|(idx, slot)| {
                slot.as_ref().and_then(|s| {
                    if s.expected_oid != oid {
                        Some((idx, s.color_index))
                    } else {
                        None
                    }
                })
            })
            .collect();

        let mut edges_to_next_row: Vec<GraphEdge> = pass_through_lanes
            .iter()
            .map(|&(lane_idx, color_idx)| GraphEdge {
                from_lane: lane_idx,
                to_lane: lane_idx,
                color_index: color_idx,
            })
            .collect();

        // Free extra lanes that converged into `oid` on the previous step
        for &converged_lane in matching_lanes.iter().skip(1) {
            lanes[converged_lane] = None;
        }

        // Clear primary lane temporarily before placing parents
        lanes[commit_lane] = None;

        // Place parents into lanes and emit outgoing edges from `commit_lane`
        for (p_idx, parent_oid) in parents.iter().enumerate() {
            // Does another lane already track this parent?
            if let Some(existing_lane) = lanes.iter().position(|slot| {
                slot.as_ref()
                    .map(|s| &s.expected_oid == parent_oid)
                    .unwrap_or(false)
            }) {
                if p_idx == 0 && existing_lane > commit_lane && lanes[commit_lane].is_none() {
                    // Keep the primary trunk anchored on the leftmost lane (`commit_lane`)
                    // and curve the right-hand converging lane smoothly back into `commit_lane`.
                    lanes[existing_lane] = None;
                    lanes[commit_lane] = Some(LaneSlot {
                        expected_oid: parent_oid.clone(),
                        color_index: commit_color,
                    });
                    for edge in &mut edges_to_next_row {
                        if edge.from_lane == existing_lane && edge.to_lane == existing_lane {
                            edge.to_lane = commit_lane;
                        }
                    }
                    edges_to_next_row.push(GraphEdge {
                        from_lane: commit_lane,
                        to_lane: commit_lane,
                        color_index: commit_color,
                    });
                } else {
                    let edge_color = if p_idx == 0 {
                        commit_color
                    } else {
                        lanes[existing_lane]
                            .as_ref()
                            .map(|s| s.color_index)
                            .unwrap_or(commit_color)
                    };
                    edges_to_next_row.push(GraphEdge {
                        from_lane: commit_lane,
                        to_lane: existing_lane,
                        color_index: edge_color,
                    });
                }
            } else if p_idx == 0 && lanes[commit_lane].is_none() {
                // First parent continues straight down `commit_lane`
                lanes[commit_lane] = Some(LaneSlot {
                    expected_oid: parent_oid.clone(),
                    color_index: commit_color,
                });
                edges_to_next_row.push(GraphEdge {
                    from_lane: commit_lane,
                    to_lane: commit_lane,
                    color_index: commit_color,
                });
            } else {
                // Secondary parent (merge commit) opens a new branch lane
                let branch_color = next_color;
                next_color = (next_color + 1) % 8;
                let target_lane = find_or_push_empty_lane(&mut lanes);
                lanes[target_lane] = Some(LaneSlot {
                    expected_oid: parent_oid.clone(),
                    color_index: branch_color,
                });
                edges_to_next_row.push(GraphEdge {
                    from_lane: commit_lane,
                    to_lane: target_lane,
                    color_index: branch_color,
                });
            }
        }

        // Trim trailing empty slots to keep `active_lane_count` compact
        while matches!(lanes.last(), Some(None)) {
            lanes.pop();
        }

        let active_lane_count = lanes.len().max(commit_lane + 1);

        rows.push(CommitGraphRow {
            oid,
            short_oid,
            parents,
            author_name,
            author_email,
            author_timestamp,
            subject,
            refs,
            graph: GraphNodeLayout {
                lane: commit_lane,
                color_index: commit_color,
                active_lane_count,
                pass_through_lanes,
                edges_to_next_row,
            },
        });
    }

    rows
}

fn find_or_push_empty_lane(lanes: &mut Vec<Option<LaneSlot>>) -> usize {
    if let Some(empty_idx) = lanes.iter().position(|slot| slot.is_none()) {
        empty_idx
    } else {
        lanes.push(None);
        lanes.len() - 1
    }
}

fn parse_decorations(raw: &str) -> Vec<CommitRefBadge> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }

    let mut badges = Vec::new();
    for part in trimmed.split(", ") {
        let token = part.trim();
        if token.is_empty() {
            continue;
        }
        if let Some(target_branch) = token.strip_prefix("HEAD -> ") {
            badges.push(CommitRefBadge {
                name: "HEAD".to_string(),
                kind: RefKind::Head,
            });
            badges.push(CommitRefBadge {
                name: target_branch.to_string(),
                kind: RefKind::LocalBranch,
            });
        } else if token == "HEAD" {
            badges.push(CommitRefBadge {
                name: "HEAD".to_string(),
                kind: RefKind::Head,
            });
        } else if let Some(tag) = token.strip_prefix("tag: ") {
            badges.push(CommitRefBadge {
                name: tag.to_string(),
                kind: RefKind::Tag,
            });
        } else if token.contains('/') {
            badges.push(CommitRefBadge {
                name: token.to_string(),
                kind: RefKind::RemoteBranch,
            });
        } else {
            badges.push(CommitRefBadge {
                name: token.to_string(),
                kind: RefKind::LocalBranch,
            });
        }
    }

    badges
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allocates_lanes_for_merge_and_converges_back_to_lane_zero() {
        // c3 merges c1 (main) and c2 (feature), both branching from c0
        let sample = concat!(
            "c3\x1fc3\x1fc1 c2\x1fAlice\x1falice@dev\x1f1700000300\x1fHEAD -> main\x1fMerge feature\0",
            "c2\x1fc2\x1fc0\x1fBob\x1fbob@dev\x1f1700000200\x1ffeature\x1fAdd feature\0",
            "c1\x1fc1\x1fc0\x1fAlice\x1falice@dev\x1f1700000100\x1f\x1fMain work\0",
            "c0\x1fc0\x1f\x1fAlice\x1falice@dev\x1f1700000000\x1ftag: v0.1.0\x1fInitial commit\0",
        );

        let rows = parse_log_and_layout_graph(sample.as_bytes());
        assert_eq!(rows.len(), 4);
        assert_eq!(rows[0].graph.lane, 0); // Merge commit on lane 0
        assert_eq!(rows[1].graph.lane, 1); // Feature commit branched on lane 1
        assert_eq!(rows[2].graph.lane, 0); // Main commit continues on lane 0
        assert_eq!(rows[3].graph.lane, 0); // Root commit converges back on lane 0
    }
}
