import React from 'react';
import {Text} from 'react-native';
const online=new Set(['card','apple_pay','google_pay','Credit / Debit Card','Apple Pay','Google Pay']);
export const isStripeMethod=method=>online.has(method);
export const PaymentsProvider=({children})=>children;
export const Wallet=()=> <Text style={{color:'#c7c8d1'}}>Wallet is available in the native Ultra Sneakers app.</Text>;
export const OrderPayment=({order})=>isStripeMethod(order.payment_method)&&order.payment_status==='unpaid'?<Text style={{color:'#c7c8d1'}}>Use the secure native app or the store website to pay this order.</Text>:null;
