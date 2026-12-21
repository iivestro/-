import {createElement,type ReactNode} from 'react';
type Props={children?:ReactNode;[name:string]:unknown};
export function Map({children,...props}:Props){return createElement('MapLibreMap',props,children)}
export function Marker({children,...props}:Props){return createElement('MapLibreMarker',props,children)}
export function Camera(props:Props){return createElement('MapLibreCamera',props)}
