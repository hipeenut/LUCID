import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { StorefrontLayout } from '../layouts/StorefrontLayout.jsx';
import { ProtectedRoute } from '../components/ProtectedRoute.jsx';
import { LoadingSkeleton } from '../components/ui/UIKit.jsx';
import { STAFF_ROLES } from '../utils/constants.js';

import { HomePage } from '../pages/storefront/HomePage.jsx';

const lazyNamed = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));

const CatalogPage = lazyNamed(() => import('../pages/storefront/CatalogPage.jsx'), 'CatalogPage');
const ProductDetailPage = lazyNamed(
  () => import('../pages/storefront/ProductDetailPage.jsx'),
  'ProductDetailPage'
);
const BrandsPage = lazyNamed(
  () => import('../pages/storefront/BrandsAndFlashSalePages.jsx'),
  'BrandsPage'
);
const FlashSalePage = lazyNamed(
  () => import('../pages/storefront/BrandsAndFlashSalePages.jsx'),
  'FlashSalePage'
);
const WishlistPage = lazyNamed(
  () => import('../pages/storefront/WishlistAndCartPages.jsx'),
  'WishlistPage'
);
const CartPage = lazyNamed(
  () => import('../pages/storefront/WishlistAndCartPages.jsx'),
  'CartPage'
);
const CheckoutPage = lazyNamed(
  () => import('../pages/storefront/CheckoutAndSuccessPages.jsx'),
  'CheckoutPage'
);
const OrderSuccessPage = lazyNamed(
  () => import('../pages/storefront/CheckoutAndSuccessPages.jsx'),
  'OrderSuccessPage'
);
const LoginPage = lazyNamed(() => import('../pages/storefront/AuthPages.jsx'), 'LoginPage');
const RegisterPage = lazyNamed(() => import('../pages/storefront/AuthPages.jsx'), 'RegisterPage');
const AccountLayout = lazyNamed(
  () => import('../pages/storefront/AccountPages.jsx'),
  'AccountLayout'
);
const AccountProfilePage = lazyNamed(
  () => import('../pages/storefront/AccountProfileAndAddresses.jsx'),
  'AccountProfilePage'
);
const AccountAddressesPage = lazyNamed(
  () => import('../pages/storefront/AccountProfileAndAddresses.jsx'),
  'AccountAddressesPage'
);
const AccountVouchersPage = lazyNamed(
  () => import('../pages/storefront/AccountPages.jsx'),
  'AccountVouchersPage'
);
const AccountOrdersPage = lazyNamed(
  () => import('../pages/storefront/AccountPages.jsx'),
  'AccountOrdersPage'
);
const AccountOrderDetailPage = lazyNamed(
  () => import('../pages/storefront/AccountPages.jsx'),
  'AccountOrderDetailPage'
);
const AccountReturnsPage = lazyNamed(
  () => import('../pages/storefront/AccountPages.jsx'),
  'AccountReturnsPage'
);
const AccountReviewsPage = lazyNamed(
  () => import('../pages/storefront/AccountPages.jsx'),
  'AccountReviewsPage'
);

const AdminLayout = lazyNamed(() => import('../layouts/AdminLayout.jsx'), 'AdminLayout');
const AdminDashboardPage = lazyNamed(
  () => import('../pages/admin/AdminDashboardAndReportsPages.jsx'),
  'AdminDashboardPage'
);
const AdminReportsPage = lazyNamed(
  () => import('../pages/admin/AdminDashboardAndReportsPages.jsx'),
  'AdminReportsPage'
);
const AdminProductsPage = lazyNamed(
  () => import('../pages/admin/AdminCatalogPages.jsx'),
  'AdminProductsPage'
);
const AdminVariantsPage = lazyNamed(
  () => import('../pages/admin/AdminCatalogPages.jsx'),
  'AdminVariantsPage'
);
const AdminCategoriesPage = lazyNamed(
  () => import('../pages/admin/AdminCatalogPages.jsx'),
  'AdminCategoriesPage'
);
const AdminRecycleBinPage = lazyNamed(
  () => import('../pages/admin/AdminRecycleBinPage.jsx'),
  'AdminRecycleBinPage'
);
const AdminBrandsPage = lazyNamed(
  () => import('../pages/admin/AdminCatalogPages.jsx'),
  'AdminBrandsPage'
);
const AdminReviewsPage = lazyNamed(
  () => import('../pages/admin/AdminCatalogPages.jsx'),
  'AdminReviewsPage'
);
const AdminStockDocumentDetailPage = lazyNamed(
  () => import('../pages/admin/AdminStockDocumentDetailPage.jsx'),
  'AdminStockDocumentDetailPage'
);
const AdminInventoryPage = lazyNamed(
  () => import('../pages/admin/AdminInventoryPages.jsx'),
  'AdminInventoryPage'
);
const AdminStockReceiptsPage = lazyNamed(
  () => import('../pages/admin/AdminInventoryPages.jsx'),
  'AdminStockReceiptsPage'
);
const AdminStockIssuesPage = lazyNamed(
  () => import('../pages/admin/AdminInventoryPages.jsx'),
  'AdminStockIssuesPage'
);
const AdminStockChecksPage = lazyNamed(
  () => import('../pages/admin/AdminInventoryPages.jsx'),
  'AdminStockChecksPage'
);
const AdminSuppliersPage = lazyNamed(
  () => import('../pages/admin/AdminInventoryPages.jsx'),
  'AdminSuppliersPage'
);
const AdminOrdersPage = lazyNamed(
  () => import('../pages/admin/AdminOrdersAndReturnsPages.jsx'),
  'AdminOrdersPage'
);
const AdminReturnsPage = lazyNamed(
  () => import('../pages/admin/AdminOrdersAndReturnsPages.jsx'),
  'AdminReturnsPage'
);
const AdminPromotionsPage = lazyNamed(
  () => import('../pages/admin/AdminPromotionsAndUsersPages.jsx'),
  'AdminPromotionsPage'
);
const AdminVouchersPage = lazyNamed(
  () => import('../pages/admin/AdminPromotionsAndUsersPages.jsx'),
  'AdminVouchersPage'
);
const AdminCustomersPage = lazyNamed(
  () => import('../pages/admin/AdminPromotionsAndUsersPages.jsx'),
  'AdminCustomersPage'
);
const AdminStaffPage = lazyNamed(
  () => import('../pages/admin/AdminPromotionsAndUsersPages.jsx'),
  'AdminStaffPage'
);
const AdminMembershipPage = lazyNamed(
  () => import('../pages/admin/AdminMembershipPage.jsx'),
  'AdminMembershipPage'
);
const AdminBannersPage = lazyNamed(
  () => import('../pages/admin/AdminMerchandisingPages.jsx'),
  'AdminBannersPage'
);
const AdminFlashSalesPage = lazyNamed(
  () => import('../pages/admin/AdminMerchandisingPages.jsx'),
  'AdminFlashSalesPage'
);
const AdminSuggestionsPage = lazyNamed(
  () => import('../pages/admin/AdminMerchandisingPages.jsx'),
  'AdminSuggestionsPage'
);
const AccountMembershipPage = lazyNamed(
  () => import('../pages/storefront/AccountMembershipPage.jsx'),
  'AccountMembershipPage'
);
const SystemStatusPage = lazyNamed(
  () => import('../pages/SystemStatusPage.jsx'),
  'SystemStatusPage'
);

function RouteFallback() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <LoadingSkeleton rows={6} />
    </div>
  );
}

export function AppRoutes() {
  return (
    <Suspense fallback={<RouteFallback />}>
      <Routes>
        {/* Storefront (SF-01 → SF-17) */}
        <Route element={<StorefrontLayout />}>
          <Route index element={<HomePage />} />
          <Route path="products" element={<CatalogPage />} />
          <Route path="products/:slug" element={<ProductDetailPage />} />
          <Route path="brands" element={<BrandsPage />} />
          <Route path="flash-sale" element={<FlashSalePage />} />
          <Route path="flash-sales" element={<Navigate to="/flash-sale" replace />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="system-status" element={<SystemStatusPage />} />

          {/* Customer Protected Storefront Routes */}
          <Route
            path="wishlist"
            element={
              <ProtectedRoute allowedRoles={['CUSTOMER']}>
                <WishlistPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="cart"
            element={
              <ProtectedRoute allowedRoles={['CUSTOMER']}>
                <CartPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="checkout"
            element={
              <ProtectedRoute allowedRoles={['CUSTOMER']}>
                <CheckoutPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="order-success/:orderId"
            element={
              <ProtectedRoute allowedRoles={['CUSTOMER']}>
                <OrderSuccessPage />
              </ProtectedRoute>
            }
          />

          {/* Customer Account Hub (SF-12 → SF-17) */}
          <Route
            path="account"
            element={
              <ProtectedRoute allowedRoles={['CUSTOMER']}>
                <AccountLayout />
              </ProtectedRoute>
            }
          >
            <Route index element={<AccountProfilePage />} />
            <Route path="membership" element={<AccountMembershipPage />} />
            <Route path="addresses" element={<AccountAddressesPage />} />
            <Route path="vouchers" element={<AccountVouchersPage />} />
            <Route path="orders" element={<AccountOrdersPage />} />
            <Route path="orders/:orderId" element={<AccountOrderDetailPage />} />
            <Route path="returns" element={<AccountReturnsPage />} />
            <Route path="reviews" element={<AccountReviewsPage />} />
          </Route>
        </Route>

        {/* Admin Backoffice (AD-01 → AD-17) */}
        <Route
          path="admin"
          element={
            <ProtectedRoute allowedRoles={STAFF_ROLES}>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<AdminDashboardPage />} />
          <Route path="reports" element={<AdminReportsPage />} />
          <Route path="profile" element={<AccountProfilePage />} />

          <Route
            path="orders"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'ORDER_STAFF', 'WAREHOUSE_STAFF']}>
                <AdminOrdersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="returns"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'ORDER_STAFF', 'WAREHOUSE_STAFF']}>
                <AdminReturnsPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="inventory"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_STAFF']}>
                <AdminInventoryPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="stock-receipts/:id"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_STAFF']}>
                <AdminStockDocumentDetailPage kind="receipts" />
              </ProtectedRoute>
            }
          />
          <Route
            path="stock-receipts"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_STAFF']}>
                <AdminStockReceiptsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="stock-issues/:id"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_STAFF']}>
                <AdminStockDocumentDetailPage kind="issues" />
              </ProtectedRoute>
            }
          />
          <Route
            path="stock-issues"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_STAFF']}>
                <AdminStockIssuesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="stock-checks/:id"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_STAFF']}>
                <AdminStockDocumentDetailPage kind="checks" />
              </ProtectedRoute>
            }
          />
          <Route
            path="stock-checks"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_STAFF']}>
                <AdminStockChecksPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="recycle-bin"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_STAFF', 'PROMOTION_STAFF']}>
                <AdminRecycleBinPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="suppliers"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'WAREHOUSE_STAFF']}>
                <AdminSuppliersPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="flash-sales"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'PROMOTION_STAFF']}>
                <AdminFlashSalesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="suggestions"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'PROMOTION_STAFF']}>
                <AdminSuggestionsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="promotions"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'PROMOTION_STAFF']}>
                <AdminPromotionsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="vouchers"
            element={
              <ProtectedRoute allowedRoles={['ADMIN', 'PROMOTION_STAFF']}>
                <AdminVouchersPage />
              </ProtectedRoute>
            }
          />

          <Route
            path="banners"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminBannersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="products"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminProductsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="variants"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminVariantsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="categories"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminCategoriesPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="brands"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminBrandsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="reviews"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminReviewsPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="customers"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminCustomersPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="membership"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminMembershipPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="staff"
            element={
              <ProtectedRoute allowedRoles={['ADMIN']}>
                <AdminStaffPage />
              </ProtectedRoute>
            }
          />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
