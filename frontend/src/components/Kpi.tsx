import type { ElementType, ReactNode } from "react";

interface KpiProps {
  label: string;
  value: string;
  icon: ElementType;
  tone?: string;
  note?: ReactNode;
}

export default function Kpi({
  label,
  value,
  icon: Icon,
  tone = "blue",
  note,
}: KpiProps) {
  return (
    <article className={`kpi ${tone === "gradient" ? "kpi-gradient" : ""}`}>
      <div className="kpi-top">
        <span className="kpi-label">{label}</span>
        <div className={`kpi-icon ${tone}`}>
          <Icon size={18} />
        </div>
      </div>

      <strong className="kpi-value">{value}</strong>

      {note && <div className="kpi-note">{note}</div>}
    </article>
  );
}
