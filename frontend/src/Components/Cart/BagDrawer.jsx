import React from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { AiOutlineClose } from "react-icons/ai";
import { removeBagItem, updateBagQuantity } from "../../redux/Slice/cartSlice";
import { formatCurrency } from "../../api/client";

const BagDrawer = ({ isOpen, onClose }) => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { cartItems } = useSelector((state) => state.cart);

  if (!isOpen) return null;

  const subtotal = cartItems.reduce(
    (sum, item) => sum + (item.product?.price || 0) * item.quantity,
    0
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-[1px]">
      <div className="bg-[#FAF6F0] w-full max-w-md h-full flex flex-col shadow-2xl border-l border-stone-200">
        <div className="px-6 py-4 border-b border-stone-200 flex items-center justify-between bg-white">
          <div>
            <h2 className="text-lg font-semibold text-stone-900">Your Weekend Bag</h2>
            <p className="text-xs text-stone-500">
              Pieces are locked for 10 minutes once you enter checkout.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-stone-600 hover:text-stone-900 cursor-pointer"
            aria-label="Close bag"
          >
            <AiOutlineClose size={20} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {cartItems.length === 0 ? (
            <div className="text-center py-16 text-stone-500 text-sm">
              Your bag is empty. Explore this weekend&apos;s ceramic & textile drop.
            </div>
          ) : (
            cartItems.map(({ product, quantity }) => (
              <div
                key={product._id}
                className="bg-white rounded-2xl p-3 border border-stone-200 flex gap-3 items-center"
              >
                <img
                  src={product.images?.[0]?.url || "/craft/ceramic-bowl.svg"}
                  alt={product.title}
                  className="w-16 h-16 rounded-xl object-cover bg-stone-100 shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-medium text-stone-900 truncate">
                    {product.title}
                  </h3>
                  <p className="text-xs text-stone-500">
                    {product.artisanId?.name || "Studio Piece"} · {formatCurrency(product.price)}
                  </p>
                  <div className="flex items-center gap-2 mt-2">
                    <button
                      onClick={() =>
                        dispatch(
                          updateBagQuantity({
                            productId: product._id,
                            quantity: quantity - 1,
                          })
                        )
                      }
                      className="w-6 h-6 rounded border border-stone-300 text-xs cursor-pointer"
                    >
                      -
                    </button>
                    <span className="text-xs font-medium tabular-nums">{quantity}</span>
                    <button
                      onClick={() =>
                        dispatch(
                          updateBagQuantity({
                            productId: product._id,
                            quantity: quantity + 1,
                          })
                        )
                      }
                      disabled={quantity >= (product.availableStock ?? 1)}
                      className="w-6 h-6 rounded border border-stone-300 text-xs cursor-pointer disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                </div>
                <button
                  onClick={() => dispatch(removeBagItem(product._id))}
                  className="text-xs text-stone-400 hover:text-red-600 cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ))
          )}
        </div>

        {cartItems.length > 0 && (
          <div className="p-6 bg-white border-t border-stone-200 space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-stone-600">Subtotal</span>
              <span className="font-semibold tabular-nums text-stone-900">
                {formatCurrency(subtotal)}
              </span>
            </div>
            <button
              onClick={() => {
                onClose();
                navigate("/checkout");
              }}
              className="w-full py-3 rounded-xl bg-stone-900 text-white font-medium hover:bg-[#A64B2A] transition cursor-pointer"
            >
              Reserve & Checkout (10-min Hold)
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default BagDrawer;
