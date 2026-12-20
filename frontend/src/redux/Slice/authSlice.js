import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { apiClient } from "../../api/client";

export const registerUser = createAsyncThunk(
  "auth/registerUser",
  async (userData, thunkAPI) => {
    try {
      const response = await apiClient.post("/api/auth/signup", userData);
      return response.data;
    } catch (error) {
      return thunkAPI.rejectWithValue({
        error: error.response?.data?.message || error.message,
        code: error.response?.data?.code || null,
        actualRole: error.response?.data?.actualRole || null,
        requiresPasswordReset: Boolean(error.response?.data?.requiresPasswordReset),
      });
    }
  }
);

export const loginUser = createAsyncThunk(
  "auth/loginUser",
  async (userData, thunkAPI) => {
    try {
      const response = await apiClient.post("/api/auth/login", userData);
      return response.data;
    } catch (error) {
      return thunkAPI.rejectWithValue({
        error: error.response?.data?.message || error.message,
        code: error.response?.data?.code || null,
        actualRole: error.response?.data?.actualRole || null,
        requiresPasswordReset: Boolean(error.response?.data?.requiresPasswordReset),
      });
    }
  }
);

export const requestPasswordReset = createAsyncThunk(
  "auth/requestPasswordReset",
  async (email, thunkAPI) => {
    try {
      const response = await apiClient.post("/api/auth/request-reset", { email });
      return response.data;
    } catch (error) {
      return thunkAPI.rejectWithValue({
        error: error.response?.data?.message || error.message,
      });
    }
  }
);

export const resetPassword = createAsyncThunk(
  "auth/resetPassword",
  async ({ email, token, newPassword }, thunkAPI) => {
    try {
      const response = await apiClient.post("/api/auth/reset-password", {
        email,
        token,
        newPassword,
      });
      return response.data;
    } catch (error) {
      return thunkAPI.rejectWithValue({
        error: error.response?.data?.message || error.message,
      });
    }
  }
);

export const admin = createAsyncThunk("auth/admin", async (_, thunkAPI) => {
  const token = localStorage.getItem("token");
  if (!token) {
    return thunkAPI.rejectWithValue({ error: "No token found" });
  }
  try {
    const response = await apiClient.post("/api/auth/admin", {});
    return response.data;
  } catch (error) {
    return thunkAPI.rejectWithValue({
      error: error.response?.data?.message || error.message,
    });
  }
});

let parsedUser = null;
try {
  const storedUser = localStorage.getItem("user");
  if (storedUser && storedUser !== "undefined") {
    parsedUser = JSON.parse(storedUser);
  }
} catch {
  parsedUser = null;
}

function persistSession(state, payload) {
  const user = {
    userId: payload.userId,
    name: payload.name,
    email: payload.email,
    phone: payload.phone,
    address: payload.address,
    role: payload.role || (payload.isAdmin ? "admin" : "customer"),
    isAdmin: Boolean(payload.isAdmin || payload.role === "admin"),
    artisanId: payload.artisanId || null,
  };
  state.user = user;
  state.token = payload.token;
  state.error = null;
  state.requiresPasswordReset = false;
  localStorage.setItem("token", payload.token);
  localStorage.setItem("user", JSON.stringify(user));
}

const authSlice = createSlice({
  name: "auth",
  initialState: {
    user: parsedUser,
    token: localStorage.getItem("token") || null,
    isLoading: false,
    error: null,
    requiresPasswordReset: false,
    adminData: null,
  },
  reducers: {
    logout: (state) => {
      state.user = null;
      state.token = null;
      state.adminData = null;
      state.requiresPasswordReset = false;
      localStorage.removeItem("token");
      localStorage.removeItem("user");
    },
    clearAuthError: (state) => {
      state.error = null;
      state.requiresPasswordReset = false;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(registerUser.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.isLoading = false;
        persistSession(state, action.payload);
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload?.error || "Registration failed";
        state.requiresPasswordReset = Boolean(action.payload?.requiresPasswordReset);
      })
      .addCase(loginUser.pending, (state) => {
        state.isLoading = true;
        state.error = null;
        state.requiresPasswordReset = false;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.isLoading = false;
        persistSession(state, action.payload);
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload?.error || "Login failed";
        state.requiresPasswordReset = Boolean(action.payload?.requiresPasswordReset);
      })
      .addCase(resetPassword.fulfilled, (state, action) => {
        state.isLoading = false;
        persistSession(state, action.payload);
      })
      .addCase(admin.pending, (state) => {
        state.isLoading = true;
        state.error = null;
      })
      .addCase(admin.fulfilled, (state, action) => {
        state.isLoading = false;
        state.adminData = action.payload;
      })
      .addCase(admin.rejected, (state, action) => {
        state.isLoading = false;
        state.error = action.payload?.error || "Unauthorized";
      });
  },
});

export const { logout, clearAuthError } = authSlice.actions;
export default authSlice.reducer;
