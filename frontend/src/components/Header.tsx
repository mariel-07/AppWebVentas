import { CalendarDays, LogOut } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useAuth, userInitials, userRoleLabel } from "../auth";

interface HeaderProps {
  title: string;
  subtitle: string;
}

export default function Header({ title, subtitle }: HeaderProps) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const formattedDate = new Date().toLocaleDateString("es-PE", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="breadcrumbs">
          Internet Hegoras <span>/</span> <b>{title}</b>
        </div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>

      <div className="top-actions">
        <div className="top-date-pill" title="Fecha actual">
          <CalendarDays size={14} />
          <span>{formattedDate}</span>
        </div>

        <div className="top-divider" aria-hidden="true" />

        <div className="top-user">
          <div className="avatar">{userInitials(user?.full_name)}</div>
          <div>
            <b>{user?.full_name || "Usuario"}</b>
            <small>{userRoleLabel(user?.role)}</small>
          </div>
        </div>

        <button
          type="button"
          className="icon-button top-logout"
          onClick={() => void handleLogout()}
          title="Cerrar sesión"
          aria-label="Cerrar sesión"
        >
          <LogOut size={16} />
        </button>
      </div>
    </header>
  );
}
