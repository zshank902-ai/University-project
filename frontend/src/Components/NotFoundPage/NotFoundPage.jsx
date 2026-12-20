import React from "react";
import { Link } from "react-router-dom";

const NotFoundPage = () => {
  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center px-4 py-16 text-center space-y-5">
      <p className="text-xs uppercase tracking-[0.25em] text-[#A64B2A] font-semibold">
        404 · Page Not Found
      </p>
      <h1 className="text-4xl font-serif font-semibold text-stone-900">
        This shelf is empty.
      </h1>
      <p className="text-sm text-stone-600 max-w-md">
        The piece or page you are looking for does not exist or may have moved to the Drop Calendar archive.
      </p>
      <div className="flex gap-3">
        <Link
          to="/"
          className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-[#A64B2A] transition"
        >
          Back to Current Drop
        </Link>
        <Link
          to="/drops"
          className="px-5 py-2.5 rounded-xl border border-stone-300 text-stone-800 text-xs font-semibold hover:border-stone-900 transition"
        >
          View Drop Calendar
        </Link>
      </div>
    </div>
  );
};

export default NotFoundPage;
