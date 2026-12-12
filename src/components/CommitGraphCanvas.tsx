import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CommitGraphRow } from "../types/git";

const ROW_HEIGHT = 32;
const LANE_WIDTH = 18;
const GRAPH_PADDING_LEFT = 16;

const SWIMLANE_COLORS = [
  "#3b82f6", // blue
  "#3fb950", // green
  "#a371f7", // purple
  "#f0883e", // orange
  "#f778ba", // pink
  "#56d4dd", // cyan
  "#e3b341", // amber
  "#ff7b72", // coral
];

function laneX(lane: number): number {
  return GRAPH_PADDING_LEFT + lane * LANE_WIDTH;
}

function rowCenterY(rowIndex: number): number {
  return rowIndex * ROW_HEIGHT + ROW_HEIGHT / 2;
}

function formatRelativeTime(unixSeconds: number): string {
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000) - unixSeconds);
  if (diffSec < 60) return "just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 30) return `${Math.floor(diffSec / 86400)}d ago`;
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10);
}

interface CommitGraphCanvasProps {
  commits: CommitGraphRow[];
}

export const CommitGraphCanvas: React.FC<CommitGraphCanvasProps> = ({ commits }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [selectedOid, setSelectedOid] = useState<string | null>(
    commits[0]?.oid ?? null
  );

  const maxLanes = useMemo(() => {
    let max = 1;
    for (const c of commits) {
      max = Math.max(max, c.graph.activeLaneCount, c.graph.lane + 1);
      for (const edge of c.graph.edgesToNextRow) {
        max = Math.max(max, edge.fromLane + 1, edge.toLane + 1);
      }
    }
    return Math.min(max, 14);
  }, [commits]);

  const graphColumnWidth = GRAPH_PADDING_LEFT * 2 + maxLanes * LANE_WIDTH;
  const totalHeight = commits.length * ROW_HEIGHT;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = graphColumnWidth * dpr;
    canvas.height = Math.max(1, totalHeight) * dpr;
    canvas.style.width = `${graphColumnWidth}px`;
    canvas.style.height = `${totalHeight}px`;

    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, graphColumnWidth, totalHeight);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";

    // 1. Draw swimlane edges between row `i` and row `i + 1`
    commits.forEach((commit, rowIdx) => {
      const y1 = rowCenterY(rowIdx);
      const y2 = rowCenterY(rowIdx + 1);

      for (const edge of commit.graph.edgesToNextRow) {
        const x1 = laneX(edge.fromLane);
        const x2 = laneX(edge.toLane);
        const color = SWIMLANE_COLORS[edge.colorIndex % SWIMLANE_COLORS.length];

        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        if (x1 === x2) {
          ctx.lineTo(x2, y2);
        } else {
          const midY = (y1 + y2) / 2;
          ctx.bezierCurveTo(x1, midY, x2, midY, x2, y2);
        }
        ctx.stroke();
      }
    });

    // 2. Draw commit nodes on top of edges
    commits.forEach((commit, rowIdx) => {
      const cx = laneX(commit.graph.lane);
      const cy = rowCenterY(rowIdx);
      const color = SWIMLANE_COLORS[commit.graph.colorIndex % SWIMLANE_COLORS.length];
      const isMerge = commit.parents.length > 1;

      ctx.beginPath();
      ctx.arc(cx, cy, isMerge ? 5 : 4, 0, Math.PI * 2);
      ctx.fillStyle = isMerge ? "#0d1117" : color;
      ctx.fill();
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = color;
      ctx.stroke();
    });
  }, [commits, graphColumnWidth, totalHeight]);

  if (commits.length === 0) {
    return (
      <div className="history-container">
        <div className="empty-state">
          <span>No commits in this repository yet. Stage files in Working Copy to create your initial commit.</span>
        </div>
      </div>
    );
  }

  return (
    <div className="history-container">
      <div className="pane-header">
        <span style={{ paddingLeft: graphColumnWidth - 10 }}>Graph & Commit Description</span>
        <div style={{ display: "flex", gap: 24, color: "var(--text-muted)", fontWeight: 500 }}>
          <span style={{ width: 150 }}>Author</span>
          <span style={{ width: 82 }}>Commit</span>
          <span style={{ width: 135, textAlign: "right" }}>Date</span>
        </div>
      </div>

      <div className="history-scroll">
        <div className="history-table" style={{ height: totalHeight }}>
          <canvas ref={canvasRef} className="graph-canvas" />

          {commits.map((commit) => (
            <div
              key={commit.oid}
              className={`commit-row ${selectedOid === commit.oid ? "selected" : ""}`}
              style={{ paddingLeft: graphColumnWidth }}
              onClick={() => setSelectedOid(commit.oid)}
            >
              <div className="commit-subject-cell">
                {commit.refs.map((badge) => (
                  <span
                    key={`${badge.kind}:${badge.name}`}
                    className={`ref-badge ref-${badge.kind}`}
                  >
                    {badge.name}
                  </span>
                ))}
                <span className="commit-subject-text" title={commit.subject}>
                  {commit.subject}
                </span>
              </div>

              <span className="commit-meta-author" title={`${commit.authorName} <${commit.authorEmail}>`}>
                {commit.authorName}
              </span>
              <span className="commit-meta-sha">{commit.shortOid}</span>
              <span className="commit-meta-date">
                {formatRelativeTime(commit.authorTimestamp)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
