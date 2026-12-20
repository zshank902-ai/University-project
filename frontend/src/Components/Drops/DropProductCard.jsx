import React from "react";
import { Link } from "react-router-dom";
import { useDispatch } from "react-redux";
import { toast } from "react-toastify";
import { addBagItem } from "../../redux/Slice/cartSlice";
import { formatCurrency } from "../../api/client";

const DropProductCard = ({ product, dropStatus }) => {
  const dispatch = useDispatch();
  const avail = product.availableStock ?? 0;
  const reserved = product.reservedStock ?? 0;
  const isLive = dropStatus === "live";
  const isPreview = dropStatus === "preview";

  let badgeText = "Sold Out";
  let badgeClass = "bg-stone-200 text-stone-700";
  if (isPreview) {
    badgeText = product.isOneOfAKind ? "Preview · 1-of-1" : `Preview · ${product.totalStock} pcs`;
    badgeClass = "bg-amber-100 text-amber-900";
  } else if (avail === 1) {
    badgeText = "Only 1 Left";
    badgeClass = "bg-[#A64B2A]/15 text-[#A64B2A]";
  } else if (avail > 1) {
    badgeText = `${avail} Available`;
    badgeClass = "bg-emerald-100 text-emerald-900";
  } else if (reserved > 0) {
    badgeText = "Held in Checkout";
    badgeClass = "bg-amber-100 text-amber-900";
  }

  const handleAdd = (e) => {
    e.preventDefault();
    if (!isLive || avail <= 0) return;
    dispatch(addBagItem({ product, quantity: 1 }));
    toast.success(`Added "${product.title}" to your bag`);
  };

  return (
    <article className="bg-white rounded-2xl border border-stone-200 overflow-hidden flex flex-col hover:shadow-md transition-shadow">
      <Link to={`/products/${product.slug}`} className="block relative aspect-square bg-[#F5EFE6]">
        <img
          src={product.images?.[0]?.url || "/craft/ceramic-bowl.svg"}
          alt={product.title}
          loading="lazy"
          className="w-full h-full object-cover"
        />
        <span
          className={`absolute top-3 left-3 text-[11px] font-semibold px-2.5 py-1 rounded-full ${badgeClass}`}
        >
          {badgeText}
        </span>
      </Link>

      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div>
          <p className="text-[11px] uppercase tracking-wider text-stone-500">
            {product.artisanId?.name || "Partner Studio"} · {product.category}
          </p>
          <Link
            to={`/products/${product.slug}`}
            className="text-base font-semibold text-stone-900 hover:text-[#A64B2A] mt-0.5 block"
          >
            {product.title}
          </Link>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-stone-100">
          <span className="text-base font-semibold tabular-nums text-stone-900">
            {formatCurrency(product.price)}
          </span>
          {isLive && avail > 0 ? (
            <button
              onClick={handleAdd}
              className="px-3.5 py-1.5 rounded-xl bg-stone-900 text-white text-xs font-medium hover:bg-[#A64B2A] transition cursor-pointer"
            >
              Add to Bag
            </button>
          ) : (
            <Link
              to={`/products/${product.slug}`}
              className="px-3.5 py-1.5 rounded-xl border border-stone-300 text-stone-700 text-xs font-medium hover:border-stone-900 transition"
            >
              {isPreview ? "Preview Piece" : "View Piece"}
            </Link>
          )}
        </div>
      </div>
    </article>
  );
};

export default DropProductCard;
