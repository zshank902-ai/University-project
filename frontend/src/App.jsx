import React from "react";
import { Routes, Route, useLocation } from "react-router-dom";
import Navbar from "./Components/Navbar/Navbar";
import Footer from "./Components/Footer/Footer";
import Home from "./Pages/Home";
import DropsCalendar from "./Pages/DropsCalendar";
import ProductDetailPage from "./Pages/ProductDetailPage";
import CheckoutPage from "./Pages/CheckoutPage";
import OrderStatusPage from "./Pages/OrderStatusPage";
import MyOrdersPage from "./Pages/MyOrdersPage";
import Login from "./Pages/Login";
import Signup from "./Pages/Signup";
import AdminPrivateRoute from "./Components/ProtectedRoutes/AdminPrivateRoute";
import ArtisanPrivateRoute from "./Components/ProtectedRoutes/ArtisanPrivateRoute";
import PrivateRoute from "./Components/ProtectedRoutes/PrivateRoute";
import AdminDashboard from "./Pages/Admin/AdminDashboard";
import AdminDropsPage from "./Pages/Admin/AdminDropsPage";
import AdminOrdersPage from "./Pages/Admin/AdminOrdersPage";
import AdminAccountingPage from "./Pages/Admin/AdminAccountingPage";
import AdminLogin from "./Pages/Admin/AdminLogin";
import ArtisanPortal from "./Pages/Artisan/ArtisanPortal";
import ArtisanLogin from "./Pages/Artisan/ArtisanLogin";
import NotFoundPage from "./Components/NotFoundPage/NotFoundPage";

const App = () => {
  const location = useLocation();
  const isAdminArea = location.pathname.startsWith("/admin");
  const isArtisanArea = location.pathname.startsWith("/artisan");
  const hideStorefrontChrome = isAdminArea || isArtisanArea;

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF6F0] text-stone-900">
      {!hideStorefrontChrome && <Navbar />}
      <div className="flex-1">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/drops" element={<DropsCalendar />} />
          <Route path="/drops/:slug" element={<DropsCalendar />} />
          <Route path="/products/:slug" element={<ProductDetailPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/track-order" element={<OrderStatusPage />} />
          <Route path="/orders/:orderNumber" element={<OrderStatusPage />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route
            path="/my-orders"
            element={
              <PrivateRoute>
                <MyOrdersPage />
              </PrivateRoute>
            }
          />
          <Route
            path="/myOrder"
            element={
              <PrivateRoute>
                <MyOrdersPage />
              </PrivateRoute>
            }
          />

          <Route path="/artisan/login" element={<ArtisanLogin />} />
          <Route
            path="/artisan"
            element={
              <ArtisanPrivateRoute>
                <ArtisanPortal />
              </ArtisanPrivateRoute>
            }
          />

          <Route path="/admin/login" element={<AdminLogin />} />
          <Route
            path="/admin/*"
            element={
              <AdminPrivateRoute>
                <AdminDashboard />
              </AdminPrivateRoute>
            }
          >
            <Route path="drops" element={<AdminDropsPage />} />
            <Route path="orders" element={<AdminOrdersPage />} />
            <Route path="admin-order" element={<AdminOrdersPage />} />
            <Route path="accounting" element={<AdminAccountingPage />} />
          </Route>

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </div>
      {!hideStorefrontChrome && <Footer />}
    </div>
  );
};

export default App;
