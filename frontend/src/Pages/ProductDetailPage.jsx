import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useDispatch } from "react-redux";
import { toast } from "react-toastify";
import { apiClient, formatCurrency } from "../api/client";
import { addBagItem } from "../redux/Slice/cartSlice";
import { formatSaturdaySchedule, useServerClock, formatCountdown } from "../hooks/useServerClock";

const ProductDetailPage = () => {
  const { slug } = useParams();
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const [payload, setPayload] = useState(null);
  const [qty, setQty] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const loadProduct = useCallback(async () => {
    setLoadError(null);
    try {
      const res = await apiClient.get(`/api/drops/products/${slug}`, {
        params: { _t: Date.now() },
      });
      setPayload(res.data);
      const avail = res.data?.product?.availableStock ?? 0;
      if (avail > 0) {
        setQty((prev) => Math.min(prev, avail));
      }
    } catch (err) {
      setPayload(null);
      if (err.response?.status !== 404) {
        setLoadError(
          err.response?.data?.message || "Unable to load this piece right now."
        );
      }
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    setLoading(true);
    loadProduct();
  }, [loadProduct]);

  const nowMs = useServerClock(payload?.serverNow);
  const dropObj = payload?.product?.dropId;
  const previewCountdownCheck =
    dropObj?.status === "preview" ? formatCountdown(dropObj.startsAt, nowMs) : null;

  useEffect(() => {
    if (dropObj?.status === "preview" && previewCountdownCheck?.expired) {
      loadProduct();
    }
  }, [dropObj?.status, previewCountdownCheck?.expired, loadProduct]);

  if (loading) {
    return <div className="max-w-5xl mx-auto px-4 py-14 text-stone-500 text-sm">Loading piece...</div>;
  }

  if (loadError) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-14 text-center space-y-3">
        <p className="text-red-800 text-sm font-medium">{loadError}</p>
        <div className="flex justify-center gap-3">
          <button
            onClick={loadProduct}
            className="px-5 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-[#A64B2A] cursor-pointer"
          >
            Retry
          </button>
          <Link to="/" className="px-5 py-2 rounded-xl border border-stone-300 text-stone-800 text-xs font-semibold">
            Return to Current Drop
          </Link>
        </div>
      </div>
    );
  }

  if (!payload?.product) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-14 text-center space-y-3">
        <p className="text-stone-700">Piece not found.</p>
        <Link to="/" className="text-[#A64B2A] underline text-sm">
          Return to Current Drop
        </Link>
      </div>
    );
  }

  const { product } = payload;
  const drop = product.dropId;
  const artisan = product.artisanId;
  const avail = product.availableStock ?? 0;
  const reserved = product.reservedStock ?? 0;
  const isLive = drop?.status === "live";
  const isPreview = drop?.status === "preview";
  const previewCountdown = isPreview ? formatCountdown(drop.startsAt, nowMs) : null;

  const handleAdd = (goToCheckout = false) => {
    if (!isLive || avail <= 0) return;
    dispatch(addBagItem({ product, quantity: qty }));
    if (goToCheckout) {
      navigate("/checkout");
    } else {
      toast.success("Added to bag");
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 py-10">
      <Link to={`/drops/${drop?.slug || ""}`} className="text-xs text-[#A64B2A] hover:underline">
        ← Back to Drop #{drop?.dropNumber}
      </Link>

      <div className="mt-5 grid md:grid-cols-2 gap-10 items-start">
        <div className="bg-white rounded-3xl border border-stone-200 overflow-hidden aspect-square">
          <img
            src={product.images?.[0]?.url || "/craft/ceramic-bowl.svg"}
            alt={product.title}
            className="w-full h-full object-cover"
          />
        </div>

        <div className="space-y-6">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] text-[#A64B2A] font-semibold">
              {product.category} · Drop #{drop?.dropNumber}
            </p>
            <h1 className="text-3xl font-serif font-semibold text-stone-900 mt-1">
              {product.title}
            </h1>
            <div className="text-2xl font-semibold tabular-nums text-stone-900 mt-3">
              {formatCurrency(product.price)}
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-white border border-stone-200 text-sm">
            {isPreview ? (
              <div className="text-amber-900">
                <span className="font-semibold">Drop Preview:</span> Opens{" "}
                {formatSaturdaySchedule(drop.startsAt, drop.timezone)}
                {previewCountdown && !previewCountdown.expired && (
                  <div className="font-mono text-xs mt-1">Opens in {previewCountdown.label}</div>
                )}
              </div>
            ) : !isLive ? (
              <div className="text-stone-600 font-medium">This drop has closed.</div>
            ) : avail > 0 ? (
              <div className="text-emerald-900 font-medium">
                {avail === 1
                  ? "Only 1 piece remaining — checkout holds it for 10 minutes."
                  : `${avail} pieces available right now.`}
              </div>
            ) : reserved > 0 ? (
              <div className="text-amber-900">
                <span className="font-semibold">Currently held in another shopper&apos;s checkout.</span>{" "}
                If their 10-minute payment window expires, it returns automatically.
              </div>
            ) : (
              <div className="text-stone-600 font-semibold">Sold Out</div>
            )}
          </div>

          <p className="text-stone-700 text-sm leading-relaxed">{product.description}</p>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-white border border-stone-200 rounded-2xl p-4">
            {product.dimensions && (
              <div>
                <dt className="text-stone-500">Dimensions</dt>
                <dd className="font-medium text-stone-900 mt-0.5">{product.dimensions}</dd>
              </div>
            )}
            {product.materials && (
              <div>
                <dt className="text-stone-500">Materials & Firing/Weave</dt>
                <dd className="font-medium text-stone-900 mt-0.5">{product.materials}</dd>
              </div>
            )}
            {product.careInstructions && (
              <div className="sm:col-span-2">
                <dt className="text-stone-500">Care</dt>
                <dd className="font-medium text-stone-900 mt-0.5">{product.careInstructions}</dd>
              </div>
            )}
          </dl>

          {isLive && avail > 0 && (
            <div className="flex flex-wrap items-center gap-3">
              {!product.isOneOfAKind && avail > 1 && (
                <select
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                  className="px-3 py-3 border border-stone-300 rounded-xl bg-white text-sm"
                >
                  {Array.from({ length: Math.min(avail, 10) }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      Qty {n}
                    </option>
                  ))}
                </select>
              )}
              <button
                onClick={() => handleAdd(false)}
                className="flex-1 py-3 px-5 rounded-xl border border-stone-900 text-stone-900 font-medium text-sm hover:bg-stone-100 cursor-pointer"
              >
                Add to Bag
              </button>
              <button
                onClick={() => handleAdd(true)}
                className="flex-1 py-3 px-5 rounded-xl bg-[#A64B2A] text-white font-medium text-sm hover:bg-[#8D3D20] cursor-pointer"
              >
                Reserve & Checkout
              </button>
            </div>
          )}

          {artisan && (
            <div className="bg-[#FAF6F0] border border-stone-200 rounded-2xl p-4 space-y-1">
              <div className="text-xs uppercase tracking-wider text-stone-500">
                Crafted by Studio
              </div>
              <div className="font-semibold text-stone-900">
                {artisan.name} · <span className="text-stone-600 font-normal">{artisan.location}</span>
              </div>
              <p className="text-xs text-stone-600">{artisan.bio}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProductDetailPage;
