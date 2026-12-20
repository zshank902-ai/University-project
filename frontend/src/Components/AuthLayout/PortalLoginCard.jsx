import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { toast } from "react-toastify";
import { loginUser } from "../../redux/Slice/authSlice";

const PORTAL_ROUTES = {
  customer: { path: "/login", label: "Customer Login" },
  artisan: { path: "/artisan/login", label: "Artisan Portal Login" },
  admin: { path: "/admin/login", label: "Owner Console Login" },
};

const PortalLoginCard = ({
  expectedRole,
  badge,
  title,
  subtitle,
  onSuccessPath,
  onRequiresReset,
  accentClass = "bg-stone-900 hover:bg-[#A64B2A]",
  cardClass = "bg-white border-stone-200 text-stone-900",
  badgeClass = "text-[#A64B2A]",
  inputClass = "border-stone-300 bg-white text-stone-900",
  subtleTextClass = "text-stone-500",
  footerSlot = null,
}) => {
  const [formData, setFormData] = useState({ email: "", password: "" });
  const [wrongPortalRole, setWrongPortalRole] = useState(null);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { isLoading } = useSelector((state) => state.auth);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setWrongPortalRole(null);
    const res = await dispatch(loginUser({ ...formData, expectedRole }));

    if (res.type === "auth/loginUser/fulfilled") {
      toast.success("Signed in");
      navigate(onSuccessPath);
      return;
    }

    if (res.payload?.requiresPasswordReset && onRequiresReset) {
      onRequiresReset(formData.email);
      toast.info("Imported account detected — please set a password to activate.");
      return;
    }

    if (res.payload?.code === "WRONG_PORTAL" && res.payload?.actualRole) {
      setWrongPortalRole(res.payload.actualRole);
    }
    toast.error(res.payload?.error || "Login failed");
  };

  const switchTarget = wrongPortalRole ? PORTAL_ROUTES[wrongPortalRole] : null;

  return (
    <div className={`w-full max-w-md border rounded-3xl p-8 space-y-6 shadow-xs ${cardClass}`}>
      <div>
        <p className={`text-xs uppercase tracking-[0.2em] font-semibold ${badgeClass}`}>
          {badge}
        </p>
        <h1 className="text-2xl font-serif font-semibold mt-1">{title}</h1>
        {subtitle && <p className={`text-xs mt-1.5 ${subtleTextClass}`}>{subtitle}</p>}
      </div>

      {switchTarget && (
        <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-2">
          <p>
            That account belongs to a different portal. Switch directly to{" "}
            <span className="font-semibold">{switchTarget.label}</span>:
          </p>
          <Link
            to={switchTarget.path}
            className="inline-block px-3 py-1.5 rounded-lg bg-stone-900 text-white font-medium"
          >
            Go to {switchTarget.label} →
          </Link>
        </div>
      )}

      <form className="space-y-4 text-sm" onSubmit={handleSubmit}>
        <input
          type="email"
          placeholder="Email Address"
          value={formData.email}
          onChange={(e) => setFormData({ ...formData, email: e.target.value })}
          className={`w-full px-3.5 py-2.5 border rounded-xl ${inputClass}`}
          required
        />
        <input
          type="password"
          placeholder="Password"
          value={formData.password}
          onChange={(e) => setFormData({ ...formData, password: e.target.value })}
          className={`w-full px-3.5 py-2.5 border rounded-xl ${inputClass}`}
          required
        />
        <button
          type="submit"
          disabled={isLoading}
          className={`w-full py-3 rounded-xl text-white font-semibold transition cursor-pointer disabled:opacity-50 ${accentClass}`}
        >
          {isLoading ? "Signing in..." : "Sign In"}
        </button>
      </form>

      {footerSlot}
    </div>
  );
};

export default PortalLoginCard;
