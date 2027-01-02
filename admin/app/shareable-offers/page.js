'use client';
import {useState} from 'react';
import {createClient} from '@supabase/supabase-js';
import SharedOfferManager from './SharedOfferManager';
export default function ShareableOffers(){const [db]=useState(()=>createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY));return <main style={{padding:16}}><SharedOfferManager db={db}/></main>;}
