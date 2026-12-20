import React from "react";
import { Link } from "react-router-dom";

const Footer = () => {
  return (
    <footer className="mt-20 border-t border-stone-200 bg-white py-10 px-4">
      <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between gap-6 text-sm text-stone-600">
        <div>
          <p className="font-semibold text-stone-900">Kiln & Loom Collective</p>
          <p className="text-xs text-stone-500 mt-1 max-w-md">
            Small-batch handmade ceramics and handwoven textiles from 14 independent artisans. New limited drops open every Saturday at 19:00 KST.
          </p>
        </div>
        <div className="flex flex-wrap gap-6 text-xs font-medium">
          <Link to="/" className="hover:text-stone-900">Current Drop</Link>
          <Link to="/drops" className="hover:text-stone-900">Drop Calendar</Link>
          <Link to="/track-order" className="hover:text-stone-900">Order Status</Link>
          <Link to="/login" className="hover:text-stone-900">Sign In</Link>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
