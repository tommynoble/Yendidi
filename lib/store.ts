import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_CURRENCY } from '@/lib/money';

export interface CartItem {
    id: string;
    name: string;
    image: string | null;
    price: number;
    quantity: number;
    cookId: string;
    cookName: string;
    /** The dinner's currency (ISO code, e.g. "GHS", "USD"). Missing = cedis, the only currency before Stripe. */
    currency?: string;
}

/** A cart item's currency, with older items (saved before currencies existed) counted as cedis. */
export const itemCurrency = (item: Pick<CartItem, 'currency'>) => (item.currency || DEFAULT_CURRENCY).toUpperCase();

interface AppState {
    isCookMode: boolean;
    userName: string;
    cartItems: CartItem[];
    setCookMode: (mode: boolean) => void;
    toggleCookMode: () => void;
    setUserName: (name: string) => void;
    /** Returns false (and adds nothing) when the item's currency differs from what is already in the cart. */
    addToCart: (item: Omit<CartItem, 'quantity'>, quantity: number) => boolean;
    removeFromCart: (mealId: string) => void;
    updateQuantity: (mealId: string, quantity: number) => void;
    clearCart: () => void;
    getCartTotal: () => number;
    getCartCount: () => number;
}

export const useAppStore = create<AppState>()(
    persist(
        (set, get) => ({
            isCookMode: false,
            userName: '',
            cartItems: [],
            setCookMode: (mode) => set({ isCookMode: mode }),
            toggleCookMode: () => set((state) => ({ isCookMode: !state.isCookMode })),
            setUserName: (name) => set({ userName: name }),
            addToCart: (item, quantity) => {
                // One cart = one currency = one checkout, so a total can never add cedis to dollars. Screens ask the
                // diner first (lib/cartCurrency.ts); this is the backstop if one forgets.
                if (get().cartItems.some(ci => itemCurrency(ci) !== itemCurrency(item))) return false;
                set((state) => {
                    const existing = state.cartItems.find(ci => ci.id === item.id);
                    if (existing) {
                        return {
                            cartItems: state.cartItems.map(ci =>
                                ci.id === item.id ? { ...ci, quantity: ci.quantity + quantity } : ci
                            ),
                        };
                    }
                    return { cartItems: [...state.cartItems, { ...item, quantity }] };
                });
                return true;
            },
            removeFromCart: (mealId) => set((state) => ({
                cartItems: state.cartItems.filter(ci => ci.id !== mealId),
            })),
            updateQuantity: (mealId, quantity) => set((state) => ({
                cartItems: quantity <= 0
                    ? state.cartItems.filter(ci => ci.id !== mealId)
                    : state.cartItems.map(ci => ci.id === mealId ? { ...ci, quantity } : ci),
            })),
            clearCart: () => set({ cartItems: [] }),
            getCartTotal: () => get().cartItems.reduce((sum, ci) => sum + ci.price * ci.quantity, 0),
            getCartCount: () => get().cartItems.reduce((sum, ci) => sum + ci.quantity, 0),
        }),
        {
            name: 'yendidii-app-store',
            storage: createJSONStorage(() => AsyncStorage),
            // Only the mode needs to survive a restart — cart/userName are
            // either re-derived from the server or cheap to lose on reinstall.
            partialize: (state) => ({ isCookMode: state.isCookMode }),
        }
    )
);
