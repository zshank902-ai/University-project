const crypto = require('crypto');
const defaultModels = require('../models');
const { cacheService } = require('../services/cacheService');

async function syncDropScheduleStatuses(Drop, now = new Date()) {
  const promoted = await Drop.updateMany(
    { status: 'preview', startsAt: { $lte: now }, endsAt: { $gte: now } },
    { $set: { status: 'live' } },
  );
  const closed = await Drop.updateMany(
    { status: 'live', endsAt: { $lt: now } },
    { $set: { status: 'closed' } },
  );
  if ((promoted?.modifiedCount || 0) > 0 || (closed?.modifiedCount || 0) > 0) {
    cacheService.invalidatePrefix('drops:');
  }
}

function sendWithCacheHeaders(res, payload, maxAgeSec = 5, swrSec = 10) {
  const body = JSON.stringify(payload);
  const etag = `"${crypto.createHash('sha1').update(body).digest('hex')}"`;
  res.setHeader(
    'Cache-Control',
    `public, max-age=${maxAgeSec}, stale-while-revalidate=${swrSec}`,
  );
  res.setHeader('ETag', etag);
  return res.status(200).type('application/json').send(body);
}

async function getServerTime(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const now = new Date();
  return res.status(200).json({
    success: true,
    serverNow: now.toISOString(),
    epochMs: now.getTime(),
    timezone: process.env.SHOP_TIMEZONE || 'Asia/Seoul',
  });
}

async function listDrops(req, res) {
  try {
    const { Drop, Product } = req.models || defaultModels;
    await syncDropScheduleStatuses(Drop);
    const { value, cacheHit } = await cacheService.getOrLoad(
      'drops:list',
      10000,
      async () => {
        const drops = await Drop.find({ status: { $ne: 'draft' } })
          .select('-expenses -__v')
          .sort({ startsAt: -1 })
          .lean();

        const dropIds = drops.map((d) => d._id);
        const counts = await Product.aggregate([
          {
            $match: {
              dropId: { $in: dropIds },
              status: { $in: ['active', 'sold_out'] },
            },
          },
          {
            $group: {
              _id: '$dropId',
              totalPieces: { $sum: 1 },
              availableUnits: { $sum: '$availableStock' },
              totalUnits: { $sum: '$totalStock' },
            },
          },
        ]);
        const countMap = new Map(counts.map((c) => [String(c._id), c]));

        return drops.map((d) => ({
          ...d,
          summary: countMap.get(String(d._id)) || {
            totalPieces: 0,
            availableUnits: 0,
            totalUnits: 0,
          },
        }));
      },
    );

    res.setHeader('X-Cache', cacheHit ? 'HIT' : 'MISS');
    return sendWithCacheHeaders(res, {
      success: true,
      serverNow: new Date().toISOString(),
      drops: value,
    });
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: 'Failed to load drops' });
  }
}

async function getCurrentDrop(req, res) {
  try {
    const { Drop, Product } = req.models || defaultModels;
    await syncDropScheduleStatuses(Drop);
    const { value, cacheHit } = await cacheService.getOrLoad(
      'drops:current',
      5000,
      async () => {
        let drop = await Drop.findOne({ status: 'live' })
          .select('-expenses -__v')
          .sort({ startsAt: -1 })
          .lean();

        if (!drop) {
          drop = await Drop.findOne({ status: 'preview' })
            .select('-expenses -__v')
            .sort({ startsAt: 1 })
            .lean();
        }
        if (!drop) {
          drop = await Drop.findOne({ status: 'closed' })
            .select('-expenses -__v')
            .sort({ startsAt: -1 })
            .lean();
        }
        if (!drop) {
          return { drop: null, products: [] };
        }

        const products = await Product.find({
          dropId: drop._id,
          status: { $in: ['active', 'sold_out'] },
        })
          .select('-__v')
          .populate('artisanId', 'name slug craftType location')
          .sort({ createdAt: 1 })
          .lean();

        return { drop, products };
      },
    );

    res.setHeader('X-Cache', cacheHit ? 'HIT' : 'MISS');
    return sendWithCacheHeaders(res, {
      success: true,
      serverNow: new Date().toISOString(),
      ...value,
    });
  } catch (error) {
    console.error('getCurrentDrop error:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Failed to load current drop' });
  }
}

async function getDropBySlug(req, res) {
  try {
    const { Drop, Product } = req.models || defaultModels;
    await syncDropScheduleStatuses(Drop);
    const { slug } = req.params;
    const category = req.query.category || 'all';
    const cacheKey = `drops:slug:${slug}:cat:${category}`;

    const { value, cacheHit } = await cacheService.getOrLoad(
      cacheKey,
      5000,
      async () => {
        const drop = await Drop.findOne({ slug, status: { $ne: 'draft' } })
          .select('-expenses -__v')
          .lean();
        if (!drop) return null;

        const productFilter = {
          dropId: drop._id,
          status: { $in: ['active', 'sold_out'] },
        };
        if (category === 'ceramics' || category === 'textiles') {
          productFilter.category = category;
        }

        const products = await Product.find(productFilter)
          .select('-__v')
          .populate('artisanId', 'name slug craftType location')
          .sort({ createdAt: 1 })
          .lean();

        return { drop, products };
      },
    );

    if (!value) {
      return res
        .status(404)
        .json({ success: false, message: 'Drop not found' });
    }

    res.setHeader('X-Cache', cacheHit ? 'HIT' : 'MISS');
    return sendWithCacheHeaders(res, {
      success: true,
      serverNow: new Date().toISOString(),
      ...value,
    });
  } catch (error) {
    console.error('getDropBySlug error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to load drop details',
    });
  }
}

async function getProductBySlug(req, res) {
  try {
    const { Product } = req.models || defaultModels;
    const { slug } = req.params;
    const cacheKey = `products:slug:${slug}`;

    const { value, cacheHit } = await cacheService.getOrLoad(
      cacheKey,
      5000,
      async () => {
        const product = await Product.findOne({ slug })
          .select('-__v')
          .populate('artisanId', 'name slug craftType location bio avatarUrl')
          .populate(
            'dropId',
            'dropNumber title slug startsAt endsAt status timezone',
          )
          .lean();
        return product;
      },
    );

    if (!value) {
      return res
        .status(404)
        .json({ success: false, message: 'Product not found' });
    }

    res.setHeader('X-Cache', cacheHit ? 'HIT' : 'MISS');
    return sendWithCacheHeaders(res, {
      success: true,
      serverNow: new Date().toISOString(),
      product: value,
    });
  } catch (error) {
    console.error('getProductBySlug error:', error);
    return res
      .status(500)
      .json({ success: false, message: 'Failed to load product' });
  }
}

async function listArtisans(req, res) {
  try {
    const { Artisan } = req.models || defaultModels;
    const { value, cacheHit } = await cacheService.getOrLoad(
      'artisans:active',
      60000,
      async () => {
        return Artisan.find({ isActive: true })
          .select('name slug craftType location bio avatarUrl')
          .sort({ name: 1 })
          .lean();
      },
    );
    res.setHeader('X-Cache', cacheHit ? 'HIT' : 'MISS');
    return sendWithCacheHeaders(
      res,
      { success: true, artisans: value },
      30,
      60,
    );
  } catch (error) {
    return res
      .status(500)
      .json({ success: false, message: 'Failed to load artisans' });
  }
}

module.exports = {
  getServerTime,
  listDrops,
  getCurrentDrop,
  getDropBySlug,
  getProductBySlug,
  listArtisans,
};
