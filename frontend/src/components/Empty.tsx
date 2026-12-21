import { Inbox } from "lucide-react";

interface EmptyProps {
  text: string;
}

export default function Empty({ text }: EmptyProps) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Inbox size={20} />
      </div>
      <p>{text}</p>
    </div>
  );
}
