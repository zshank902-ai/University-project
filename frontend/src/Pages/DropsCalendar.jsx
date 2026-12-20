import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { apiClient } from "../api/client";
import {
  formatCountdown,
  formatSaturdaySchedule,
  useServerClock,
} from "../hooks/useServerClock";
import DropProductCard from "../Components/Drops/DropProductCard";

const DropsCalendar = () => {
  const { slug } = useParams();
  const [dropsData, setDropsData] = useState(null);
  const [selectedDropPayload, setSelectedDropPayload] = useState(null);
  const [category, setCategory] = useState("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const fetchDrops = useCallback(() => {
    setLoading(true);
    setLoadError(null);
    setCategory("all");
    if (slug) {
      apiClient
        .get(`/api/drops/${slug}`)
        .then((res) => setSelectedDropPayload(res.data))
        .catch((err) => {
          setSelectedDropPayload(null);
          if (err.response?.status !== 404) {
            setLoadError(
              err.response?.data?.message || "Unable to load this drop right now."
            );
          }
        })
        .finally(() => setLoading(false));
    } else {
      apiClient
        .get("/api/drops")
        .then((res) => setDropsData(res.data))
        .catch((err) => {
          setDropsData({ drops: [] });
          setLoadError(
            err.response?.data?.message || "Unable to load the drop calendar right now."
          );
        })
        .finally(() => setLoading(false));
    }
  }, [slug]);

  useEffect(() => {
    fetchDrops();
  }, [fetchDrops]);

  const nowMs = useServerClock(
    slug ? selectedDropPayload?.serverNow : dropsData?.serverNow
  );

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-12 text-stone-500 text-sm">
        Loading weekend drop calendar...
      </div>
    );
  }

  if (slug) {
    if (loadError) {
      return (
        <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
          <h1 className="text-2xl font-serif font-semibold text-stone-900">
            Could Not Load Drop
          </h1>
          <p className="text-sm text-red-800">{loadError}</p>
          <div className="flex justify-center gap-3">
            <button
              onClick={fetchDrops}
              className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-[#A64B2A] cursor-pointer"
            >
              Retry
            </button>
            <Link
              to="/drops"
              className="px-5 py-2.5 rounded-xl border border-stone-300 text-stone-800 text-xs font-semibold hover:border-stone-900"
            >
              ← Back to Drop Calendar
            </Link>
          </div>
        </div>
      );
    }

    if (!selectedDropPayload?.drop) {
      return (
        <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
          <h1 className="text-2xl font-serif font-semibold text-stone-900">Drop Not Found</h1>
          <p className="text-sm text-stone-600">
            This release could not be found or has not been published yet.
          </p>
          <Link
            to="/drops"
            className="inline-block px-5 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-[#A64B2A]"
          >
            ← Back to Drop Calendar
          </Link>
        </div>
      );
    }

    const { drop, products } = selectedDropPayload;
    const filteredProducts = (products || []).filter(
      (p) => category === "all" || p.category === category
    );
    const countdown = formatCountdown(
      drop.status === "preview" ? drop.startsAt : drop.endsAt,
      nowMs
    );

    return (
      <div className="max-w-7xl mx-auto px-4 py-10 space-y-8">
        <div className="bg-white border border-stone-200 rounded-3xl p-6 md:p-8 flex flex-col md:flex-row justify-between gap-6">
          <div>
            <Link to="/drops" className="text-xs text-[#A64B2A] hover:underline">
              ← Back to Drop Calendar
            </Link>
            <h1 className="text-3xl font-serif font-semibold text-stone-900 mt-2">
              Drop #{drop.dropNumber}: {drop.title}
            </h1>
            <p className="text-sm text-stone-600 mt-1">{drop.description}</p>
            <p className="text-xs text-stone-500 mt-2">
              {formatSaturdaySchedule(drop.startsAt, drop.timezone)}
            </p>
          </div>
          {drop.status !== "closed" && countdown && (
            <div className="bg-[#1F1D1A] text-white rounded-2xl px-6 py-4 self-start">
              <div className="text-[11px] uppercase tracking-wider text-[#D9825B]">
                {drop.status === "preview" ? "Opens In" : "Closes In"}
              </div>
              <div className="text-xl font-mono font-semibold tabular-nums mt-1">
                {countdown.label}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-4">
          <p className="text-xs text-stone-500">{filteredProducts.length} piece(s)</p>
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

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {filteredProducts.map((p) => (
            <DropProductCard key={p._id} product={p} dropStatus={drop.status} />
          ))}
        </div>
      </div>
    );
  }

  const drops = dropsData?.drops || [];

  return (
    <div className="max-w-6xl mx-auto px-4 py-10 space-y-6">
      <header>
        <p className="text-xs uppercase tracking-[0.2em] text-[#A64B2A] font-semibold">
          Saturday 19:00 KST Releases
        </p>
        <h1 className="text-3xl font-serif font-semibold text-stone-900 mt-1">
          Drop Calendar
        </h1>
        <p className="text-sm text-stone-600 mt-1">
          Browse live drops, preview upcoming Saturday 19:00 pieces, or revisit archived editions.
        </p>
      </header>

      <div className="space-y-4">
        {loadError && (
          <div className="bg-white rounded-2xl border border-red-200 p-6 text-center space-y-3">
            <p className="text-sm text-red-800 font-medium">{loadError}</p>
            <button
              onClick={fetchDrops}
              className="px-5 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-[#A64B2A] cursor-pointer"
            >
              Retry
            </button>
          </div>
        )}
        {drops.map((drop) => {
          const countdown =
            drop.status === "preview"
              ? formatCountdown(drop.startsAt, nowMs)
              : drop.status === "live"
              ? formatCountdown(drop.endsAt, nowMs)
              : null;

          return (
            <div
              key={drop._id}
              className="bg-white border border-stone-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span
                    className={`text-[11px] uppercase px-2.5 py-0.5 rounded-full font-semibold ${
                      drop.status === "live"
                        ? "bg-emerald-100 text-emerald-900"
                        : drop.status === "preview"
                        ? "bg-amber-100 text-amber-900"
                        : "bg-stone-200 text-stone-700"
                    }`}
                  >
                    {drop.status}
                  </span>
                  <span className="text-xs text-stone-500">Drop #{drop.dropNumber}</span>
                </div>
                <h2 className="text-xl font-semibold text-stone-900">{drop.title}</h2>
                <p className="text-xs text-stone-500">
                  {formatSaturdaySchedule(drop.startsAt, drop.timezone)} ·{" "}
                  {drop.summary?.totalPieces ?? 0} pieces ({drop.summary?.availableUnits ?? 0}{" "}
                  available)
                </p>
              </div>

              <div className="flex items-center gap-4">
                {countdown && !countdown.expired && (
                  <div className="text-right">
                    <div className="text-[10px] uppercase text-stone-500">
                      {drop.status === "preview" ? "Starts in" : "Ends in"}
                    </div>
                    <div className="font-mono text-sm font-semibold tabular-nums">
                      {countdown.label}
                    </div>
                  </div>
                )}
                <Link
                  to={`/drops/${drop.slug}`}
                  className="px-4 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-[#A64B2A] transition"
                >
                  {drop.status === "live" ? "Shop Drop" : "View Catalog"}
                </Link>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default DropsCalendar;
