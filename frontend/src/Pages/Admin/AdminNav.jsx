import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDispatch, useSelector } from "react-redux";
import { IoMdMenu } from "react-icons/io";
import { toast } from "react-toastify";
import { logout } from "../../redux/Slice/authSlice";

const AdminNav = ({ onOpenSidebar }) => {
  const { user } = useSelector((state) => state.auth);
  const navigate = useNavigate();
  const dispatch = useDispatch();

  const handleLogout = () => {
    dispatch(logout());
    toast.success("Signed out of Owner Console");
    navigate("/admin/login");
  };

  return (
    <header className="sticky top-0 z-20 md:ml-64 bg-white border-b border-stone-200 px-4 md:px-8 py-3 flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenSidebar}
          className="md:hidden p-2 rounded-lg bg-stone-900 text-white shrink-0 cursor-pointer"
          aria-label="Toggle admin navigation"
        >
          <IoMdMenu size={20} />
        </button>
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-[#A64B2A]">
            Owner Operations Console
          </p>
          <p className="text-xs text-stone-500 truncate">
            Signed in as {user?.name || "Shop Owner"} ({user?.email})
          </p>
        </div>
      </div>

      <div className="flex items-center gap-4 text-xs shrink-0">
        <Link to="/" className="text-stone-600 hover:text-stone-900 font-medium">
          View Storefront
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="px-3 py-1.5 rounded-lg border border-red-200 text-red-700 font-medium hover:bg-red-50 transition cursor-pointer"
        >
          Sign Out
        </button>
      </div>
    </header>
  );
};

export default AdminNav;
