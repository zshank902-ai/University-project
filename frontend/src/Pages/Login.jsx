import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { toast } from "react-toastify";
import PortalLoginCard from "../Components/AuthLayout/PortalLoginCard";
import { requestPasswordReset, resetPassword } from "../redux/Slice/authSlice";

const Login = () => {
  const [activationMode, setActivationMode] = useState(false);
  const [activationEmail, setActivationEmail] = useState("");
  const [resetState, setResetState] = useState({ token: "", newPassword: "" });
  const dispatch = useDispatch();
  const navigate = useNavigate();

  const handleRequestToken = async () => {
    const res = await dispatch(requestPasswordReset(activationEmail));
    if (res.type === "auth/requestPasswordReset/fulfilled") {
      if (res.payload?.resetToken) {
        setResetState((prev) => ({ ...prev, token: res.payload.resetToken }));
      }
      toast.success(res.payload?.message || "Reset token generated");
    } else {
      toast.error(res.payload?.error || "Could not generate reset token");
    }
  };

  const handleActivateSubmit = async (e) => {
    e.preventDefault();
    const res = await dispatch(
      resetPassword({
        email: activationEmail,
        token: resetState.token,
        newPassword: resetState.newPassword,
      })
    );
    if (res.type === "auth/resetPassword/fulfilled") {
      toast.success("Account activated and signed in!");
      navigate("/my-orders");
    } else {
      toast.error(res.payload?.error || "Activation failed");
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
      {!activationMode ? (
        <PortalLoginCard
          expectedRole="customer"
          badge="Customer Storefront"
          title="Shopper Sign In"
          subtitle="Sign in to track weekend drops, checkout faster, and view your order history."
          onSuccessPath="/"
          onRequiresReset={(email) => {
            setActivationEmail(email);
            setActivationMode(true);
          }}
          footerSlot={
            <div className="flex items-center justify-between text-xs text-stone-500 pt-1">
              <Link to="/signup" className="hover:text-stone-900 underline">
                Create customer account
              </Link>
              <button
                type="button"
                onClick={() => setActivationMode(true)}
                className="hover:text-[#A64B2A] underline cursor-pointer"
              >
                Imported customer? Activate
              </button>
            </div>
          }
        />
      ) : (
        <div className="w-full max-w-md bg-white border border-stone-200 rounded-3xl p-8 space-y-5 shadow-xs">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#A64B2A] font-semibold">
              Customer Account Activation
            </p>
            <h1 className="text-2xl font-serif font-semibold text-stone-900 mt-1">
              Activate Imported Account
            </h1>
          </div>
          <form className="space-y-4 text-sm" onSubmit={handleActivateSubmit}>
            <p className="text-xs text-stone-600">
              Your previous store orders are preserved. Request an activation token and choose your new password.
            </p>
            <input
              type="email"
              placeholder="Your Email"
              value={activationEmail}
              onChange={(e) => setActivationEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 border border-stone-300 rounded-xl"
              required
            />
            <button
              type="button"
              onClick={handleRequestToken}
              className="w-full py-2 rounded-xl border border-stone-300 text-xs font-semibold hover:border-stone-900 cursor-pointer"
            >
              Get Activation Token
            </button>
            <input
              type="text"
              placeholder="Activation Token"
              value={resetState.token}
              onChange={(e) => setResetState({ ...resetState, token: e.target.value })}
              className="w-full px-3.5 py-2.5 border border-stone-300 rounded-xl"
              required
            />
            <input
              type="password"
              placeholder="New Password (min 6 characters)"
              minLength={6}
              value={resetState.newPassword}
              onChange={(e) => setResetState({ ...resetState, newPassword: e.target.value })}
              className="w-full px-3.5 py-2.5 border border-stone-300 rounded-xl"
              required
            />
            <button
              type="submit"
              className="w-full py-3 rounded-xl bg-[#A64B2A] text-white font-semibold cursor-pointer"
            >
              Activate & Sign In
            </button>
            <button
              type="button"
              onClick={() => setActivationMode(false)}
              className="w-full text-xs text-stone-500 underline cursor-pointer"
            >
              Back to Shopper Sign In
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default Login;
