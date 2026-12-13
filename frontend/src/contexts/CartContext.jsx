import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../services/apiClient.js';
import { useAuth } from './AuthContext.jsx';

const CartContext = createContext(null);
const EMPTY_CART = { items: [], totalItems: 0 };

export function CartProvider({ children }) {
  const { user, isAuthenticated, isCustomer } = useAuth();
  const userId = user?.userId || user?.user_id || null;
  const [cart, setCart] = useState(EMPTY_CART);
  const [wishlistIds, setWishlistIds] = useState(new Set());
  const [loadingCart, setLoadingCart] = useState(false);
  const [cartError, setCartError] = useState(null);
  const cartSeqRef = useRef(0);
  const wishlistSeqRef = useRef(0);

  const cartLoadedRef = useRef(false);

  const applyCartData = useCallback((data) => {
    const items = data?.items || [];
    const totalItems =
      data?.totalItems != null
        ? Number(data.totalItems)
        : items.reduce((sum, it) => sum + Number(it.quantity || 0), 0);
    const next = { ...data, items, totalItems };
    cartLoadedRef.current = true;
    setCart(next);
    return next;
  }, []);

  const refreshCart = useCallback(async () => {
    const seq = ++cartSeqRef.current;
    if (!isAuthenticated || !isCustomer || !userId) {
      cartLoadedRef.current = false;
      setCart(EMPTY_CART);
      setCartError(null);
      setLoadingCart(false);
      return null;
    }
    setLoadingCart(true);
    setCartError(null);
    try {
      const data = await api.get('/cart');
      if (seq !== cartSeqRef.current) return null;
      return applyCartData(data);
    } catch (err) {
      if (seq !== cartSeqRef.current) return null;
      // Preserve last known cart state on transient refresh errors (e.g. window focus) unless unauthenticated or never loaded
      if (!cartLoadedRef.current || err?.status === 401 || err?.status === 403) {
        setCart(EMPTY_CART);
      }
      setCartError(err?.message || 'Không thể tải giỏ hàng.');
      return null;
    } finally {
      if (seq === cartSeqRef.current) setLoadingCart(false);
    }
  }, [isAuthenticated, isCustomer, userId, applyCartData]);

  const refreshWishlist = useCallback(async () => {
    const seq = ++wishlistSeqRef.current;
    if (!isAuthenticated || !isCustomer || !userId) {
      setWishlistIds(new Set());
      return;
    }
    try {
      const res = await api.get('/wishlists');
      if (seq !== wishlistSeqRef.current) return;
      const ids = new Set((res?.data || []).map((w) => String(w.productId || w.product_id)));
      setWishlistIds(ids);
    } catch {
      if (seq !== wishlistSeqRef.current) return;
      setWishlistIds(new Set());
    }
  }, [isAuthenticated, isCustomer, userId]);

  useEffect(() => {
    // Immediately clear previous user's cart/wishlist on user change or logout (H-15)
    cartLoadedRef.current = false;
    setCart(EMPTY_CART);
    setWishlistIds(new Set());
    setCartError(null);
    refreshCart();
    refreshWishlist();
  }, [userId, refreshCart, refreshWishlist]);

  useEffect(() => {
    if (!isAuthenticated || !isCustomer || !userId) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') refreshCart();
    };
    window.addEventListener('focus', refreshCart);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', refreshCart);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [isAuthenticated, isCustomer, userId, refreshCart]);

  const addToCart = useCallback(
    async (variantId, quantity = 1) => {
      try {
        const updated = await api.post('/cart/items', { variantId: String(variantId), quantity: Number(quantity) });
        if (updated?.items) return applyCartData(updated);
        return await refreshCart();
      } catch (err) {
        if (err.code === 'CART_SKU_LIMIT_REACHED' || err.code === 'CART_VALUE_LIMIT_REACHED') {
          await refreshCart();
        }
        throw err;
      }
    },
    [refreshCart, applyCartData]
  );

  const toggleWishlist = useCallback(
    async (productId) => {
      const key = String(productId);
      if (wishlistIds.has(key)) {
        await api.delete(`/wishlists/${key}`);
        setWishlistIds((prev) => {
          const next = new Set(prev);
          next.delete(key);
          return next;
        });
        return false;
      }
      await api.post('/wishlists', { productId: key });
      setWishlistIds((prev) => new Set(prev).add(key));
      return true;
    },
    [wishlistIds]
  );

  const value = useMemo(() => {
    const items = cart.items || [];
    const totalItems = cart.totalItems || 0;
    const skuCount = cart.skuCount ?? items.length ?? 0;
    const skuLimit = cart.skuLimit ?? null;
    const remainingCapacity = skuLimit != null ? Math.max(0, skuLimit - totalItems) : null;
    const cartValue =
      cart.cartValue != null
        ? Number(cart.cartValue)
        : items.reduce((sum, it) => sum + Number(it.sellingPrice || 0) * Number(it.quantity || 0), 0);
    const orderValueLimit = cart.orderValueLimit != null ? Number(cart.orderValueLimit) : null;
    const remainingValue = orderValueLimit != null ? Math.max(0, orderValueLimit - cartValue) : null;
    const atSkuLimit = skuLimit != null && (totalItems >= skuLimit || skuCount >= skuLimit);
    const overSkuLimit = skuLimit != null && (totalItems > skuLimit || skuCount > skuLimit);
    const atValueLimit = orderValueLimit != null && cartValue >= orderValueLimit;
    const overValueLimit = orderValueLimit != null && cartValue > orderValueLimit;
    return {
      cart,
      cartCount: totalItems,
      remainingCapacity,
      cartValue,
      orderValueLimit,
      remainingValue,
      atSkuLimit,
      overSkuLimit,
      atValueLimit,
      overValueLimit,
      atAnyCartLimit: atSkuLimit || atValueLimit,
      wishlistIds,
      wishlistCount: wishlistIds.size,
      loadingCart,
      cartError,
      refreshCart,
      applyCartData,
      refreshWishlist,
      addToCart,
      toggleWishlist,
    };
  }, [cart, wishlistIds, loadingCart, cartError, refreshCart, applyCartData, refreshWishlist, addToCart, toggleWishlist]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within CartProvider');
  return ctx;
}
