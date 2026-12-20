import { createSlice } from "@reduxjs/toolkit";

function loadInitialBag() {
  try {
    const raw = localStorage.getItem("kiln_loom_bag");
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveBag(items) {
  localStorage.setItem("kiln_loom_bag", JSON.stringify(items));
}

const cartSlice = createSlice({
  name: "cart",
  initialState: {
    cartItems: loadInitialBag(),
    activeReservation: null,
  },
  reducers: {
    addBagItem: (state, action) => {
      const { product, quantity = 1 } = action.payload;
      if (!product?._id) return;

      // Enforce single-drop cart consistency so checkout reserves cleanly inside one drop
      const dropId = product.dropId?._id || product.dropId;
      const existingDropId =
        state.cartItems[0]?.product?.dropId?._id || state.cartItems[0]?.product?.dropId;
      if (existingDropId && dropId && String(existingDropId) !== String(dropId)) {
        state.cartItems = [];
      }

      const existing = state.cartItems.find((i) => i.product._id === product._id);
      const maxAvail = Math.max(0, Number(product.availableStock ?? 0));
      if (maxAvail <= 0) return;

      if (existing) {
        existing.quantity = Math.min(maxAvail, existing.quantity + quantity);
        existing.product = product;
      } else {
        state.cartItems.push({
          product,
          quantity: Math.min(Math.max(1, quantity), maxAvail),
        });
      }
      saveBag(state.cartItems);
    },
    updateBagQuantity: (state, action) => {
      const { productId, quantity } = action.payload;
      const item = state.cartItems.find((i) => i.product._id === productId);
      if (!item) return;
      if (quantity <= 0) {
        state.cartItems = state.cartItems.filter((i) => i.product._id !== productId);
      } else {
        item.quantity = Math.min(quantity, Math.max(1, item.product.availableStock || quantity));
      }
      saveBag(state.cartItems);
    },
    removeBagItem: (state, action) => {
      const productId = action.payload;
      state.cartItems = state.cartItems.filter((i) => i.product._id !== productId);
      saveBag(state.cartItems);
    },
    clearCart: (state) => {
      state.cartItems = [];
      state.activeReservation = null;
      saveBag([]);
      sessionStorage.removeItem("kiln_loom_checkout_hold");
    },
    setActiveReservation: (state, action) => {
      state.activeReservation = action.payload;
    },
  },
});

export const {
  addBagItem,
  updateBagQuantity,
  removeBagItem,
  clearCart,
  setActiveReservation,
} = cartSlice.actions;

export default cartSlice.reducer;
