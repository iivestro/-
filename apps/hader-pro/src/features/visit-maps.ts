import {requireNativeModule} from 'expo';
import type {HomeLocation} from '@hader/mobile-shared/care';

type VisitMapsNative = {openVisit(latitude:number,longitude:number):Promise<void>;openVisitWaze(latitude:number,longitude:number):Promise<void>};

// The native module repeats validation and owns the fixed HTTPS destination.
export async function openVisitMap({latitude,longitude}:HomeLocation,provider:'google'|'waze'='google'):Promise<void>{
 if(!Number.isFinite(latitude)||latitude< -90||latitude>90||
    !Number.isFinite(longitude)||longitude< -180||longitude>180){
   throw new Error('Invalid visit coordinates');
 }
 const native=requireNativeModule<VisitMapsNative>('HaderVisitMaps');
 if(provider==='waze')await native.openVisitWaze(latitude,longitude);
 else await native.openVisit(latitude,longitude);
}
