import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch } from "react-redux";
import { toast } from "react-toastify";
import { registerUser } from "../redux/Slice/authSlice";

const Signup = () => {
  const [formData, setFormData] = useState({
    name: "",
    email: "",
    password: "",
    phone: "",
  });
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const handleSubmit = async (e) => {
    e.preventDefault();
    const res = await dispatch(registerUser(formData));
    if (res.type === "auth/registerUser/fulfilled") {
      toast.success("Welcome to Kiln & Loom");
      navigate("/");
    } else {
      toast.error(res.payload?.error || "Registration failed");
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md bg-white border border-stone-200 rounded-3xl p-8 space-y-6 shadow-xs">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#A64B2A] font-semibold">
            Kiln & Loom
          </p>
          <h1 className="text-2xl font-serif font-semibold text-stone-900 mt-1">
            Create Account
          </h1>
        </div>

        <form className="space-y-4 text-sm" onSubmit={handleSubmit}>
          <input
            type="text"
            placeholder="Full Name"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            className="w-full px-3.5 py-2.5 border border-stone-300 rounded-xl"
            required
          />
          <input
            type="email"
            placeholder="Email Address"
            value={formData.email}
            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            className="w-full px-3.5 py-2.5 border border-stone-300 rounded-xl"
            required
          />
          <input
            type="password"
            placeholder="Password (min 6 chars)"
            minLength={6}
            value={formData.password}
            onChange={(e) => setFormData({ ...formData, password: e.target.value })}
            className="w-full px-3.5 py-2.5 border border-stone-300 rounded-xl"
            required
          />
          <input
            type="tel"
            placeholder="Phone Number (optional)"
            value={formData.phone}
            onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
            className="w-full px-3.5 py-2.5 border border-stone-300 rounded-xl"
          />
          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-stone-900 text-white font-semibold hover:bg-[#A64B2A] transition cursor-pointer"
          >
            Create Account
          </button>
          <div className="text-center text-xs text-stone-500">
            Already have an account?{" "}
            <Link to="/login" className="text-stone-900 underline">
              Sign In
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
};

export default Signup;
