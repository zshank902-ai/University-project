import React, { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import {
  formatCountdown,
  formatSaturdaySchedule,
  useServerClock,
} from "../hooks/useServerClock";
import DropProductCard from "../Components/Drops/DropProductCard";

const Home = () => {
  const [payload, setPayload] = useState(null);
  const [artisans, setArtisans] = useState([]);
  const [category, setCategory] = useState("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const fetchCurrentDrop = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [dropRes, artRes] = await Promise.all([
        apiClient.get("/api/drops/current"),
        apiClient.get("/api/drops/artisans"),
      ]);
      setPayload(dropRes.data);
      setArtisans(artRes.data.artisans || []);
    } catch (err) {
      setLoadError(
        err.response?.data?.message || "Unable to load the current weekend drop right now."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchCurrentDrop();
  }, [fetchCurrentDrop]);

  const nowMs = useServerClock(payload?.serverNow);
  const drop = payload?.drop;
  const products = (payload?.products || []).filter(
    (p) => category === "all" || p.category === category
  );

  const countdownTarget =
    drop?.status === "preview" ? drop.startsAt : drop?.status === "live" ? drop.endsAt : null;
  const countdown = formatCountdown(countdownTarget, nowMs);

  // Auto-open preview drop in UI the second Saturday 19:00 KST (or simulated startsAt) arrives
  useEffect(() => {
    if (drop?.status === "preview" && countdown?.expired) {
      fetchCurrentDrop();
    }
  }, [drop?.status, countdown?.expired, fetchCurrentDrop]);

  return (
    <div className="min-h-screen bg-[#FAF6F0]">
      <section className="max-w-7xl mx-auto px-4 pt-8 pb-10">
        <div className="bg-white border border-stone-200 rounded-3xl p-6 md:p-10 grid lg:grid-cols-3 gap-8 items-center shadow-xs">
          <div className="lg:col-span-2 space-y-4">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FAF6F0] border border-stone-200 text-xs font-semibold">
              <span
                className={`w-2 h-2 rounded-full ${
                  drop?.status === "live"
                    ? "bg-emerald-600 animate-pulse"
                    : drop?.status === "preview"
                    ? "bg-amber-500"
                    : "bg-stone-400"
                }`}
              />
              <span className="uppercase tracking-wider text-stone-700">
                {drop
                  ? `Drop #${drop.dropNumber} · ${
                      drop.status === "live"
                        ? "Live Now"
                        : drop.status === "preview"
                        ? "Saturday 19:00 Preview"
                        : "Closed Archive"
                    }`
                  : "Weekly Saturday 19:00 Drops"}
              </span>
            </div>

            <h1 className="text-3xl md:text-5xl font-serif font-semibold text-stone-900 leading-tight">
              {drop?.title || "Handmade Ceramics & Textiles from 14 Studios"}
            </h1>
            <p className="text-stone-600 text-sm md:text-base max-w-2xl">
              {drop?.description ||
                "Limited small-batch clay and handloom editions released every Saturday at 19:00. Zero overselling — checkout holds pieces cleanly for 10 minutes while you pay."}
            </p>
            {drop && (
              <p className="text-xs text-stone-500">
                Release Schedule: {formatSaturdaySchedule(drop.startsAt, drop.timezone)}
              </p>
            )}
          </div>

          <div className="bg-[#1F1D1A] text-stone-100 rounded-2xl p-6 space-y-3">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#D9825B]">
              {drop?.status === "preview"
                ? "Opens Saturday 19:00 In"
                : drop?.status === "live"
                ? "Drop Window Closes In"
                : "Next Weekend Drop"}
            </p>
            <div className="text-2xl md:text-3xl font-mono font-semibold tabular-nums">
              {countdown && !countdown.expired ? countdown.label : "Check Drop Calendar"}
            </div>
            <Link
              to="/drops"
              className="inline-block w-full text-center py-2.5 rounded-xl bg-[#A64B2A] text-white text-xs font-semibold hover:bg-[#8F3E22] transition"
            >
              View Full Drop Calendar
            </Link>
          </div>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-2xl font-serif font-semibold text-stone-900">
              {drop ? `Drop #${drop.dropNumber} Collection` : "Featured Collection"}
            </h2>
            <p className="text-xs text-stone-500">
              Crafted in limited runs across our 14 partner ceramicists and weavers.
            </p>
          </div>
          <div className="flex gap-2 text-xs font-medium">
            {["all", "ceramics", "textiles"].map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`px-4 py-2 rounded-full capitalize cursor-pointer transition ${
                  category === cat
                    ? "bg-stone-900 text-white"
                    : "bg-white border border-stone-300 text-stone-700 hover:border-stone-900"
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <div className="py-16 text-center text-stone-500 text-sm">Loading drop catalog...</div>
        ) : loadError ? (
          <div className="bg-white rounded-2xl border border-red-200 p-10 text-center space-y-3">
            <p className="text-red-800 text-sm font-medium">{loadError}</p>
            <button
              onClick={fetchCurrentDrop}
              className="px-5 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-[#A64B2A] transition cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : products.length === 0 ? (
          <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center text-stone-500 text-sm">
            No pieces found in this category. Seed the database or check the{" "}
            <Link to="/drops" className="text-[#A64B2A] underline">
              Drop Calendar
            </Link>
            .
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {products.map((product) => (
              <DropProductCard
                key={product._id}
                product={product}
                dropStatus={drop?.status}
              />
            ))}
          </div>
        )}
      </section>

      {artisans.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 mt-16 space-y-4">
          <h2 className="text-2xl font-serif font-semibold text-stone-900">
            The {artisans.length} Partner Studios
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {artisans.map((a) => (
              <div
                key={a._id}
                className="bg-white border border-stone-200 rounded-2xl p-4 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-semibold text-sm text-stone-900">{a.name}</h3>
                  <span className="text-[10px] uppercase px-2 py-0.5 rounded-full bg-[#FAF6F0] border border-stone-200 text-stone-600">
                    {a.craftType}
                  </span>
                </div>
                <p className="text-xs text-[#A64B2A]">{a.location}</p>
                <p className="text-xs text-stone-600 line-clamp-2">{a.bio}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default Home;
