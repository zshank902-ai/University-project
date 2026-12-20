import React, { useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import AdminMenu from "./AdminMenu";
import AdminNav from "./AdminNav";
import AdminDropsPage from "./AdminDropsPage";

const AdminDashboard = () => {
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen bg-[#FAF6F0]">
      <AdminMenu isOpen={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <AdminNav onOpenSidebar={() => setSidebarOpen(true)} />
      <main className="md:ml-64 p-5 md:p-8">
        {location.pathname === "/admin" ? <AdminDropsPage /> : <Outlet />}
      </main>
    </div>
  );
};

export default AdminDashboard;
