import React from "react";

export const SkeletonRows: React.FC<{
  count?: number;
  compact?: boolean;
}> = ({ count = 6, compact = false }) => {
  const widths = ["78%", "64%", "86%", "70%", "82%", "58%", "74%", "68%"];
  return (
    <div className="skeleton-stack" style={compact ? { gap: 6, padding: 8 } : undefined}>
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="skeleton-card"
          style={compact ? { padding: "7px 9px", gap: 5 } : undefined}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <div className="skeleton-box" style={{ width: 14, height: 14, borderRadius: 999, flexShrink: 0 }} />
            <div className="skeleton-box" style={{ height: 12, width: widths[idx % widths.length] }} />
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
            <div className="skeleton-box" style={{ height: 10, width: "42%" }} />
            <div className="skeleton-box" style={{ height: 10, width: "22%" }} />
          </div>
        </div>
      ))}
    </div>
  );
};

export const SkeletonDetail: React.FC<{ cards?: number }> = ({ cards = 3 }) => {
  return (
    <div className="skeleton-stack" style={{ padding: 14, gap: 12 }}>
      <div className="skeleton-card" style={{ gap: 9 }}>
        <div className="skeleton-box" style={{ height: 16, width: "55%" }} />
        <div className="skeleton-box" style={{ height: 11, width: "35%" }} />
        <div className="skeleton-box" style={{ height: 11, width: "92%", marginTop: 4 }} />
        <div className="skeleton-box" style={{ height: 11, width: "76%" }} />
      </div>
      {Array.from({ length: cards }).map((_, idx) => (
        <div key={idx} className="skeleton-card" style={{ gap: 8 }}>
          <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
            <div className="skeleton-box" style={{ height: 12, width: "38%" }} />
            <div className="skeleton-box" style={{ height: 11, width: "16%" }} />
          </div>
          <div className="skeleton-box" style={{ height: 10, width: "85%" }} />
          <div className="skeleton-box" style={{ height: 10, width: "62%" }} />
        </div>
      ))}
    </div>
  );
};
