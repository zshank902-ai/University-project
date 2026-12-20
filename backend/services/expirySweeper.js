const { expireStaleReservations } = require("./reservationService");

let sweeperTimer = null;
let isSweeping = false;

async function runSweepOnce(options = {}) {
  if (isSweeping) {
    return { skipped: true, expiredCount: 0, restoredUnits: 0 };
  }
  isSweeping = true;
  try {
    return await expireStaleReservations(options);
  } finally {
    isSweeping = false;
  }
}

function startExpirySweeper({ intervalMs = 30000, models } = {}) {
  if (sweeperTimer) {
    return sweeperTimer;
  }
  sweeperTimer = setInterval(() => {
    runSweepOnce(models ? { models } : {}).catch((err) => {
      console.error("Reservation expiry sweeper error:", err.message);
    });
  }, intervalMs);

  if (typeof sweeperTimer.unref === "function") {
    sweeperTimer.unref();
  }
  return sweeperTimer;
}

function stopExpirySweeper() {
  if (sweeperTimer) {
    clearInterval(sweeperTimer);
    sweeperTimer = null;
  }
}

module.exports = {
  runSweepOnce,
  startExpirySweeper,
  stopExpirySweeper,
};
