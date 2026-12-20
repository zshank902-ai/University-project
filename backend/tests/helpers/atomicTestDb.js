const crypto = require("crypto");
const mongoose = require("mongoose");
const { generateOrderNumber } = require("../../models/OrderModel");

function clone(val) {
  return JSON.parse(JSON.stringify(val));
}

function toStr(id) {
  return id === undefined || id === null ? id : String(id);
}

function matchCondition(doc, filter) {
  for (const [key, cond] of Object.entries(filter || {})) {
    if (key === "$or" && Array.isArray(cond)) {
      if (!cond.some((branch) => matchCondition(doc, branch))) return false;
      continue;
    }

    let val;
    if (key === "items.productId" || key === "items.artisanId") {
      const subKey = key.split(".")[1];
      val = (doc.items || []).map((i) => toStr(i[subKey]));
      if (cond && cond.$in) {
        const wanted = new Set(cond.$in.map(toStr));
        if (!val.some((id) => wanted.has(id))) return false;
        continue;
      }
      if (!val.includes(toStr(cond))) return false;
      continue;
    } else {
      val = doc[key];
    }

    if (cond && typeof cond === "object" && !Array.isArray(cond) && !(cond instanceof Date) && !(cond instanceof mongoose.Types.ObjectId)) {
      const cmpVal = val instanceof Date ? val.getTime() : typeof val === "string" && /^\d{4}-\d{2}-\d{2}T/.test(val) ? new Date(val).getTime() : val;
      const normalizeBound = (b) => (b instanceof Date ? b.getTime() : b);
      if ("$gte" in cond && !(cmpVal >= normalizeBound(cond.$gte))) return false;
      if ("$lte" in cond && !(cmpVal <= normalizeBound(cond.$lte))) return false;
      if ("$gt" in cond && !(cmpVal > normalizeBound(cond.$gt))) return false;
      if ("$lt" in cond && !(cmpVal < normalizeBound(cond.$lt))) return false;
      if ("$ne" in cond && toStr(val) === toStr(cond.$ne)) return false;
      if ("$regex" in cond) {
        const re = new RegExp(cond.$regex, cond.$options || "");
        if (!re.test(String(val || ""))) return false;
      }
      if ("$in" in cond) {
        const set = new Set(cond.$in.map(toStr));
        if (!set.has(toStr(val))) return false;
      }
    } else {
      if (toStr(val) !== toStr(cond)) return false;
    }
  }
  return true;
}

function applyUpdate(doc, update) {
  if (update.$set) {
    for (const [k, v] of Object.entries(update.$set)) {
      doc[k] = v;
    }
  }
  if (update.$inc) {
    for (const [k, delta] of Object.entries(update.$inc)) {
      doc[k] = (doc[k] || 0) + delta;
    }
  }
  if (!update.$set && !update.$inc) {
    Object.assign(doc, update);
  }
  doc.updatedAt = new Date();
}

function hydratePath(doc, path, stores) {
  if (!doc || !stores) return doc;
  const lookup = (arr, id) => {
    const found = arr.find((x) => toStr(x._id) === toStr(id));
    return found ? clone(found) : null;
  };
  if (path === "artisanId" && doc.artisanId) {
    doc.artisanId = lookup(stores.artisans, doc.artisanId) || doc.artisanId;
  } else if (path === "dropId" && doc.dropId) {
    doc.dropId = lookup(stores.drops, doc.dropId) || doc.dropId;
  } else if (path === "productId" && doc.productId) {
    doc.productId = lookup(stores.products, doc.productId) || doc.productId;
  } else if (path === "items.artisanId" && Array.isArray(doc.items)) {
    doc.items.forEach((item) => {
      if (item.artisanId) item.artisanId = lookup(stores.artisans, item.artisanId) || item.artisanId;
    });
  } else if (path === "items.productId" && Array.isArray(doc.items)) {
    doc.items.forEach((item) => {
      if (item.productId) item.productId = lookup(stores.products, item.productId) || item.productId;
    });
  }
  return doc;
}

function makeQuery(rows, stores = null) {
  let result = rows;
  const q = {
    select() {
      return q;
    },
    populate(path) {
      if (Array.isArray(result)) {
        result.forEach((doc) => hydratePath(doc, path, stores));
      } else if (result) {
        hydratePath(result, path, stores);
      }
      return q;
    },
    sort(spec) {
      if (Array.isArray(result) && spec) {
        const [[field, dir]] = Object.entries(spec);
        result = [...result].sort((a, b) => {
          const av = a[field] instanceof Date ? a[field].getTime() : a[field];
          const bv = b[field] instanceof Date ? b[field].getTime() : b[field];
          if (av === bv) return 0;
          return (av > bv ? 1 : -1) * (dir >= 0 ? 1 : -1);
        });
      }
      return q;
    },
    limit(n) {
      if (Array.isArray(result)) {
        result = result.slice(0, n);
      }
      return q;
    },
    lean() {
      return Promise.resolve(result);
    },
    then(resolve, reject) {
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return q;
}

function createCollectionWrapper(store, defaultsFn = (d) => d, stores = null) {
  return {
    _store: store,
    async create(payload) {
      const doc = defaultsFn({
        _id: payload._id || new mongoose.Types.ObjectId(),
        createdAt: new Date(),
        updatedAt: new Date(),
        ...payload,
      });
      store.push(doc);
      return clone(doc);
    },
    find(filter = {}) {
      const matched = store.filter((d) => matchCondition(d, filter)).map(clone);
      return makeQuery(matched, stores);
    },
    findById(id) {
      const doc = store.find((d) => toStr(d._id) === toStr(id)) || null;
      return makeQuery(doc ? clone(doc) : null, stores);
    },
    findOne(filter = {}) {
      const doc = store.find((d) => matchCondition(d, filter)) || null;
      return makeQuery(doc ? clone(doc) : null, stores);
    },
    async countDocuments(filter = {}) {
      return store.filter((d) => matchCondition(d, filter)).length;
    },
    async findOneAndUpdate(filter, update, opts = {}) {
      // Introduce an async tick AFTER matching only when simulating DB write? No —
      // MongoDB findOneAndUpdate executes predicate match + mutation atomically in one step.
      const idx = store.findIndex((d) => matchCondition(d, filter));
      if (idx === -1) return null;
      const before = clone(store[idx]);
      applyUpdate(store[idx], update);
      return opts.new ? clone(store[idx]) : before;
    },
    async findByIdAndUpdate(id, update, opts = {}) {
      return this.findOneAndUpdate({ _id: id }, update, opts);
    },
    async updateOne(filter, update) {
      const doc = store.find((d) => matchCondition(d, filter));
      if (!doc) return { modifiedCount: 0 };
      applyUpdate(doc, update);
      return { modifiedCount: 1 };
    },
    async updateMany(filter, update) {
      let modifiedCount = 0;
      for (const doc of store) {
        if (matchCondition(doc, filter)) {
          applyUpdate(doc, update);
          modifiedCount += 1;
        }
      }
      return { modifiedCount };
    },
  };
}

/**
 * Creates an in-memory atomic-CAS model suite matching Mongoose methods used by
 * reservationService, paymentService, and accountingService for offline deterministic tests.
 */
function createAtomicTestModels() {
  const stores = {
    artisans: [],
    drops: [],
    products: [],
    reservations: [],
    orders: [],
    auditLogs: [],
    users: [],
  };

  const InventoryReservation = createCollectionWrapper(stores.reservations, (d) => ({
    reservationToken: d.reservationToken || crypto.randomUUID(),
    status: d.status || "active",
    expiresAt: d.expiresAt || new Date(Date.now() + 10 * 60 * 1000),
    ...d,
  }), stores);
  InventoryReservation.RESERVATION_TTL_MS = 10 * 60 * 1000;

  const Order = createCollectionWrapper(stores.orders, (d) => {
    const gross = (d.subtotal || 0) + (d.shippingFee || 0);
    return {
      orderNumber: d.orderNumber || generateOrderNumber(),
      lookupToken: d.lookupToken || crypto.randomBytes(16).toString("hex"),
      idempotencyKey: d.idempotencyKey || crypto.randomUUID(),
      netAmount: d.netAmount !== undefined ? d.netAmount : Math.max(0, gross - (d.refundedAmount || 0)),
      currency: d.currency || "KRW",
      status: d.status || "pending_payment",
      ...d,
    };
  }, stores);

  const Product = createCollectionWrapper(stores.products, (d) => d, stores);
  Product.aggregate = async (pipeline = []) => {
    const matchStage = pipeline.find((s) => s.$match)?.$match || {};
    const filtered = stores.products.filter((p) => matchCondition(p, matchStage));
    const grouped = new Map();
    for (const p of filtered) {
      const key = toStr(p.dropId);
      if (!grouped.has(key)) {
        grouped.set(key, { _id: p.dropId, totalPieces: 0, availableUnits: 0, totalUnits: 0 });
      }
      const g = grouped.get(key);
      g.totalPieces += 1;
      g.availableUnits += p.availableStock || 0;
      g.totalUnits += p.totalStock || 0;
    }
    return Array.from(grouped.values());
  };

  return {
    stores,
    Artisan: createCollectionWrapper(stores.artisans, (d) => ({ isActive: true, ...d }), stores),
    Drop: createCollectionWrapper(stores.drops, (d) => d, stores),
    Product,
    InventoryReservation,
    Order,
    StockAuditLog: createCollectionWrapper(stores.auditLogs, (d) => d, stores),
    User: createCollectionWrapper(stores.users, (d) => d, stores),
  };
}

module.exports = {
  createAtomicTestModels,
};
