import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import {
  LayoutDashboard,
  Package,
  Wallet,
  Banknote,
  FileText,
  Menu,
  X,
  LogOut,
  KeyRound,
  Building2,
} from "lucide-react";

import { useAuth, userInitials, userRoleLabel } from "../auth";
import ChangePasswordModal from "./ChangePasswordModal";

const operationsNav = [
  { to: "/", label: "Panel general", icon: LayoutDashboard },
  { to: "/mantenimientos/productos", label: "Productos y ventas", icon: Package },
  {
    to: "/mantenimientos/pagos",
    label: "Cuentas por cobrar",
    icon: Wallet,
  },
];

const controlNav = [
  { to: "/mantenimientos/caja", label: "Caja y arqueo", icon: Banknote },
  { to: "/reportes", label: "Reportes", icon: FileText },
];

export default function Sidebar() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [showPwModal, setShowPwModal] = useState(false);

  async function handleLogout() {
    await logout();
    navigate("/login", { replace: true });
  }

  return (
    <>
      <button
        className="mobile-menu"
        onClick={() => setOpen(!open)}
        aria-label="Abrir menú"
      >
        <Menu size={20} />
      </button>

      {open && (
        <div className="mobile-shade" onClick={() => setOpen(false)} />
      )}

      <aside className={`sidebar ${open ? "sidebar-open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">
  <img src=".../src/images/logo.jpeg" alt="Logo de la empresa" />
</div>

          <div className="brand-text">
            <b>
              HEG<span>ORAS</span>
            </b>
            <small>GESTIÓN COMERCIAL</small>
          </div>

          <button
            className="close-menu"
            onClick={() => setOpen(false)}
            aria-label="Cerrar menú"
          >
            <X size={18} />
          </button>
        </div>

        <p className="nav-caption">OPERACIÓN</p>

        <nav>
          {operationsNav.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `nav-link ${isActive ? "active" : ""}`
              }
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <p className="nav-caption nav-caption-spaced">CONTROL Y FINANZAS</p>

        <nav>
          {controlNav.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                `nav-link ${isActive ? "active" : ""}`
              }
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="user-mini">
            <div className="avatar">{userInitials(user?.full_name)}</div>

            <div className="user-mini-meta">
              <b>{user?.full_name || "Usuario"}</b>
              <small>{userRoleLabel(user?.role)}</small>
            </div>
          </div>

          <div className="sidebar-user-actions">
            <button
              type="button"
              className="sidebar-action-btn"
              onClick={() => setShowPwModal(true)}
              title="Cambiar contraseña"
            >
              <KeyRound size={14} />
              <span>Clave</span>
            </button>
            <button
              type="button"
              className="sidebar-action-btn danger"
              onClick={() => void handleLogout()}
              title="Cerrar sesión"
            >
              <LogOut size={14} />
              <span>Salir</span>
            </button>
          </div>
        </div>
      </aside>

      <ChangePasswordModal
        open={showPwModal}
        onClose={() => setShowPwModal(false)}
      />
    </>
  );
}
