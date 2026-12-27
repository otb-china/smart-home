import {useLayout} from './preferences'
export type {Size} from './preferences'
export const ISSUES_CARD_ID='__issues__'
export const OFFLINE_CARD_ID='__offline__'
export const PLUGS_CARD_ID='__plugs__'
export const PRESENCE_CARD_ID='__presence__'
export const SWITCHES_CARD_ID='__switches__'
export const LIGHTING_CARD_ID='__lighting__'
export const ENV_CARD_ID='__env__'
export const WEATHER_CARD_ID='__weather__'
export const ENERGY_CARD_ID='__energy__'

export function useCardLayout(){return useLayout('cards')}
