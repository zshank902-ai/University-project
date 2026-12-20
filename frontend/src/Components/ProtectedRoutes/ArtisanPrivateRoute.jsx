import React from "react";
import { Navigate } from "react-router-dom";

const ArtisanPrivateRoute = ({ children }) => {
  const token = localStorage.getItem("token");
  let user = null;
  try {
    user = JSON.parse(localStorage.getItem("user") || "null");
  } catch {
    user = null;
  }

  const allowed = user && (user.role === "artisan" || user.role === "admin" || user.isAdmin);
  if (!token || !allowed) {
    return <Navigate to="/artisan/login" replace />;
  }

  return children;
};

export default ArtisanPrivateRoute;
