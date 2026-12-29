import {blockedQuery} from './featurePolicy'

export const features = Object.freeze(__QG_FEATURES__)
export const restrictMeters = !features.electricity || !features.water || !features.gas
export const isRestrictedQuery = (text:string) => blockedQuery(features,text)
