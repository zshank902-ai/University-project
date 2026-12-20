import React from "react";
import { Link } from "react-router-dom";
import PortalLoginCard from "../../Components/AuthLayout/PortalLoginCard";

const ArtisanLogin = () => {
  return (
    <div className="min-h-screen bg-[#F3F5F1] flex flex-col items-center justify-center px-4 py-12">
      <PortalLoginCard
        expectedRole="artisan"
        badge="14 Partner Studios"
        title="Artisan Portal Sign In"
        subtitle="Update your studio stock counts, submit pieces for upcoming Saturday drops, and view payouts."
        onSuccessPath="/artisan"
        accentClass="bg-[#3E5C47] hover:bg-[#2F4736]"
        badgeClass="text-[#3E5C47]"
        footerSlot={
          <div className="pt-3 border-t border-stone-200 flex items-center justify-between text-xs text-stone-500">
            <Link to="/" className="hover:text-stone-900">
              ← Back to Storefront
            </Link>
            <Link to="/admin/login" className="hover:text-[#A64B2A] font-medium">
              Owner Console →
            </Link>
          </div>
        }
      />
    </div>
  );
};

export default ArtisanLogin;
