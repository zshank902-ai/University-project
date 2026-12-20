import React from "react";
import { Link } from "react-router-dom";
import PortalLoginCard from "../../Components/AuthLayout/PortalLoginCard";

const AdminLogin = () => {
  return (
    <div className="min-h-screen bg-[#1F1D1A] flex flex-col items-center justify-center px-4 py-12">
      <PortalLoginCard
        expectedRole="admin"
        badge="Owner Operations"
        title="Admin Console Sign In"
        subtitle="Manage Saturday 19:00 drops, approve frozen-window stock edits, process refunds, and export accountant CSV ledgers."
        onSuccessPath="/admin"
        cardClass="bg-[#292622] border-stone-700 text-stone-100"
        badgeClass="text-[#D9825B]"
        subtleTextClass="text-stone-400"
        inputClass="border-stone-600 bg-[#1F1D1A] text-stone-100 placeholder:text-stone-500"
        accentClass="bg-[#A64B2A] hover:bg-[#8E3D20]"
        footerSlot={
          <div className="pt-3 border-t border-stone-700 flex items-center justify-between text-xs text-stone-400">
            <Link to="/" className="hover:text-white">
              ← Back to Storefront
            </Link>
            <Link to="/artisan/login" className="hover:text-[#86B094] font-medium">
              Artisan Portal →
            </Link>
          </div>
        }
      />
    </div>
  );
};

export default AdminLogin;
