import React from "react";
import { Link, useLocation } from "react-router-dom";
import { IoMdClose } from "react-icons/io";

const NAV_ITEMS = [
  { to: "/admin", label: "Drops & Stock Holds" },
  { to: "/admin/orders", label: "Orders & Refunds" },
  { to: "/admin/accounting", label: "Drop P&L & Accountant" },
  { to: "/artisan", label: "Artisan Portal View" },
  { to: "/", label: "← Back to Storefront" },
];

const AdminMenu = ({ isOpen, onClose }) => {
  const location = useLocation();

  return (
    <>
      {isOpen && (
        <div
          className="md:hidden fixed inset-0 bg-black/40 z-30"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={`min-h-screen flex flex-col bg-[#1F1D1A] text-stone-100 w-64 fixed top-0 left-0 z-40 transition-transform ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        } md:translate-x-0`}
      >
        <div className="px-5 pt-6 pb-5 border-b border-stone-800 flex items-start justify-between">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#D9825B] font-semibold">
              Kiln &amp; Loom
            </p>
            <h1 className="text-lg font-semibold mt-1">Owner Operations</h1>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="md:hidden p-1 text-stone-400 hover:text-white cursor-pointer"
            aria-label="Close navigation"
          >
            <IoMdClose size={20} />
          </button>
        </div>

        <ul className="flex-grow py-4 space-y-1 px-3">
          {NAV_ITEMS.map((item) => {
            const active =
              item.to === "/admin"
                ? location.pathname === "/admin"
                : location.pathname.startsWith(item.to) && item.to !== "/";
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  onClick={onClose}
                  className={`block px-3.5 py-2.5 rounded-xl text-sm transition ${
                    active
                      ? "bg-[#A64B2A] text-white font-medium"
                      : "text-stone-300 hover:bg-stone-800 hover:text-white"
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </aside>
    </>
  );
};

export default AdminMenu;
