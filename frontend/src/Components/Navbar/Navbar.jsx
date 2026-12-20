import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { FaShoppingBag } from "react-icons/fa";
import { FiMenu } from "react-icons/fi";
import { AiOutlineClose } from "react-icons/ai";
import { toast } from "react-toastify";
import { logout } from "../../redux/Slice/authSlice";
import BagDrawer from "../Cart/BagDrawer";

const Navbar = () => {
  const [bagOpen, setBagOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { user } = useSelector((state) => state.auth);
  const { cartItems } = useSelector((state) => state.cart);

  const totalCount = cartItems.reduce((sum, item) => sum + item.quantity, 0);

  const handleLogout = () => {
    dispatch(logout());
    toast.success("Signed out");
    navigate("/login");
  };

  return (
    <>
      <nav className="sticky top-0 z-40 bg-[#FAF6F0]/95 backdrop-blur border-b border-stone-200 px-4 py-3">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-full bg-[#A64B2A] text-white flex items-center justify-center font-serif text-sm font-bold">
              K
            </span>
            <div>
              <span className="font-semibold text-stone-900 tracking-tight block leading-none">
                Kiln & Loom
              </span>
              <span className="text-[10px] uppercase tracking-[0.18em] text-stone-500">
                14 Artisan Studios
              </span>
            </div>
          </Link>

          <div className="hidden md:flex items-center gap-7 text-sm font-medium text-stone-700">
            <Link to="/" className="hover:text-[#A64B2A] transition">
              Weekend Drop
            </Link>
            <Link to="/drops" className="hover:text-[#A64B2A] transition">
              Drop Calendar
            </Link>
            <Link to="/track-order" className="hover:text-[#A64B2A] transition">
              Order Status
            </Link>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setBagOpen(true)}
              className="relative flex items-center gap-2 px-3.5 py-2 rounded-full bg-white border border-stone-300 text-stone-900 text-xs font-semibold hover:border-stone-900 transition cursor-pointer"
            >
              <FaShoppingBag size={14} />
              <span>Bag</span>
              {totalCount > 0 && (
                <span className="bg-[#A64B2A] text-white text-[11px] px-1.5 py-0.2 rounded-full tabular-nums">
                  {totalCount}
                </span>
              )}
            </button>

            <div className="hidden md:flex items-center gap-2">
              {user ? (
                <>
                  <Link
                    to="/my-orders"
                    className="px-3 py-2 rounded-full text-xs font-medium text-stone-700 hover:bg-stone-200/60"
                  >
                    My Orders
                  </Link>
                  <button
                    onClick={handleLogout}
                    className="px-3 py-2 rounded-full text-xs font-medium text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    Sign Out
                  </button>
                </>
              ) : (
                <Link
                  to="/login"
                  className="px-4 py-2 rounded-full bg-stone-900 text-white text-xs font-medium hover:bg-[#A64B2A] transition"
                >
                  Sign In
                </Link>
              )}
            </div>

            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              className="md:hidden p-2 text-stone-800 cursor-pointer"
              aria-label="Toggle menu"
            >
              {mobileOpen ? <AiOutlineClose size={22} /> : <FiMenu size={22} />}
            </button>
          </div>
        </div>

        {mobileOpen && (
          <div className="md:hidden pt-4 pb-3 border-t border-stone-200 mt-3 flex flex-col gap-2 text-sm">
            <Link to="/" onClick={() => setMobileOpen(false)} className="py-1.5">
              Weekend Drop
            </Link>
            <Link to="/drops" onClick={() => setMobileOpen(false)} className="py-1.5">
              Drop Calendar
            </Link>
            <Link to="/track-order" onClick={() => setMobileOpen(false)} className="py-1.5">
              Order Status
            </Link>
            {user && (
              <Link to="/my-orders" onClick={() => setMobileOpen(false)} className="py-1.5">
                My Orders
              </Link>
            )}
            {user ? (
              <button onClick={handleLogout} className="text-left py-1.5 text-red-700">
                Sign Out
              </button>
            ) : (
              <Link to="/login" onClick={() => setMobileOpen(false)} className="py-1.5 font-semibold">
                Sign In / Activate Account
              </Link>
            )}
          </div>
        )}
      </nav>

      <BagDrawer isOpen={bagOpen} onClose={() => setBagOpen(false)} />
    </>
  );
};

export default Navbar;
