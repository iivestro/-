import {requireNativeModule} from 'expo';
import type {HomeLocation} from '@hader/mobile-shared/care';

type VisitMapsNative = {openVisit(latitude:number,longitude:number):Promise<void>};

// The native module repeats validation and owns the fixed HTTPS destination.
export async function openVisitMap({latitude,longitude}:HomeLocation):Promise<void>{
 if(!Number.isFinite(latitude)||latitude< -90||latitude>90||
    !Number.isFinite(longitude)||longitude< -180||longitude>180){
   throw new Error('Invalid visit coordinates');
 }
 await requireNativeModule<VisitMapsNative>('HaderVisitMaps').openVisit(latitude,longitude);
}
