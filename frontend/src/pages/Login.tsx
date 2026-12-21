import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import {
  ShoppingBag,
  Lock,
  User as UserIcon,
  Eye,
  EyeOff,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Banknote,
  Layers,
} from "lucide-react";

import { useAuth } from "../auth";

export default function Login() {
  const { user, loading: authLoading, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  if (authLoading) {
    return (
      <div className="auth-loading">
        <RefreshCw size={24} className="spin" />
        <span>Verificando sesión...</span>
      </div>
    );
  }

  if (user) {
    return <Navigate to="/" replace />;
  }

  const from =
    (location.state as { from?: { pathname?: string } } | null)?.from
      ?.pathname || "/";

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");

    if (!username.trim() || !password) {
      setError("Ingresa tu usuario y contraseña.");
      return;
    }

    setSubmitting(true);
    try {
      await login(username.trim(), password);
      navigate(from, { replace: true });
    } catch (err) {
      setError(
        (err as Error).message || "No se pudo iniciar sesión. Intenta de nuevo."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page">
      <section className="login-hero">
        <div className="login-brand">
          <div className="brand-mark">
            <ShoppingBag size={24} />
          </div>
          <div>
            <b>
              HEG<span>ORAS</span>
            </b>
            <small>INTERNET &amp; VENTAS</small>
          </div>
        </div>

        <div className="login-hero-body">
          <span className="welcome-tag">SISTEMA DE GESTIÓN</span>
          <h1>Controla tus ventas, categorías y caja diaria.</h1>
          <p>
            Todo conectado directamente a tu base de datos PostgreSQL en tiempo
            real: productos por categoría, arqueo físico y digital, y deudas.
          </p>

          <ul className="login-features">
            <li>
              <span>
                <Layers size={18} />
              </span>
              <div>
                <b>Categorías integradas a caja</b>
                <small>Impresiones, Golosinas, Útiles y Chupetes</small>
              </div>
            </li>
            <li>
              <span>
                <Banknote size={18} />
              </span>
              <div>
                <b>Arqueo con fondo de caja</b>
                <small>Resta el monto que queda en caja de las ventas</small>
              </div>
            </li>
            <li>
              <span>
                <ShieldCheck size={18} />
              </span>
              <div>
                <b>Acceso seguro conectado a tu BD</b>
                <small>Sesiones autenticadas en el servidor</small>
              </div>
            </li>
          </ul>
        </div>

        <p className="login-hero-foot">© 2026 Internet Hegoras</p>
      </section>

      <section className="login-card-side">
        <div className="login-card">
          <div className="login-card-head">
            <h2>Iniciar sesión</h2>
            <p>Ingresa tus credenciales para acceder al sistema.</p>
          </div>

          {error && (
            <div className="error" role="alert">
              <span>{error}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="login-form">
            <label>
              Usuario
              <div className="login-input-wrap">
                <UserIcon size={18} />
                <input
                  type="text"
                  autoComplete="username"
                  placeholder="Ej. admin"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={submitting}
                  autoFocus
                  required
                />
              </div>
            </label>

            <label>
              Contraseña
              <div className="login-input-wrap">
                <Lock size={18} />
                <input
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  placeholder="Ingresa tu contraseña"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  className="login-eye-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? "Ocultar contraseña" : "Ver contraseña"
                  }
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>

            <button
              type="submit"
              className="btn btn-primary login-submit"
              disabled={submitting}
            >
              {submitting ? (
                <RefreshCw size={17} className="spin" />
              ) : (
                <LogIn size={17} />
              )}
              {submitting ? "Ingresando..." : "Entrar al sistema"}
            </button>
          </form>

          <p className="login-hint">
            Autenticación verificada contra tu base de datos PostgreSQL.
          </p>
        </div>
      </section>
    </div>
  );
}
