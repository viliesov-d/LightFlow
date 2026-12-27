import { compareCopies } from './schedule-copies.mjs';

export const vinnytsiaSource='https://disconnection.voe.com.ua/';
export const budeSource='https://budesvitlo.com.ua/grafik/vinnytska';
export const gpvSource='https://gpv-ua.com/vinnytska-oblast';

export function collectVinnytsia(options) {
  return compareCopies(options,{operator:'vinnytsia',sourceKind:'vinnytsia_copy',
    slug:'vinnytska',id:'vinnytsia',name:'Вінницяобленерго',budeSource,gpvSource});
}
