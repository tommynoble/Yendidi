import { Alert } from 'react-native';
import { useAppStore, itemCurrency } from '@/lib/store';

// A cart holds one currency, because one checkout charges one currency (Paystack in cedis, Stripe in dollars, ...).
// Before adding a seat priced in a different currency from what is already in the cart, ask the diner whether to
// start a new cart. Resolves true when the seat can be added (no clash, or they chose to empty the cart), false if
// they kept their cart. The store refuses a mixed add anyway (lib/store.ts addToCart); this is the friendly part.
export function confirmCartCurrency(currency?: string | null): Promise<boolean> {
    const { cartItems, clearCart } = useAppStore.getState();
    const incoming = itemCurrency({ currency: currency ?? undefined });
    const clash = cartItems.find(ci => itemCurrency(ci) !== incoming);
    if (!clash) return Promise.resolve(true);

    return new Promise(resolve => {
        Alert.alert(
            'Start a new cart?',
            `Your cart has seats priced in ${itemCurrency(clash)}, and this dinner is priced in ${incoming}. A cart can only be paid in one currency, so book these separately.`,
            [
                { text: 'Keep my cart', style: 'cancel', onPress: () => resolve(false) },
                { text: 'Start new cart', style: 'destructive', onPress: () => { clearCart(); resolve(true); } },
            ],
            { cancelable: true, onDismiss: () => resolve(false) },
        );
    });
}
