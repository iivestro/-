import {useState} from 'react';
import {View,Text,StyleSheet} from 'react-native';
import {Map,Camera,Marker,type LngLat,type LngLatBounds} from '@maplibre/maplibre-react-native';
import type {NearbyDoctor,NearbyCenter} from '@hader/mobile-shared/patient';
import {MedicalIcon,PatientLine,PatientPanel,PatientAction,colors} from '@hader/mobile-shared/design';
import {clinicNavigationLinks,ClinicNavigation} from './ClinicNavigation';

type Point={latitude:number;longitude:number};
type Located<T>=T&Point;
type MapItem=({kind:'doctor';item:Located<NearbyDoctor>}|{kind:'center';item:Located<NearbyCenter>})&Point;
function located<T extends {latitude?:number;longitude?:number}>(d:T):d is Located<T>{return clinicNavigationLinks(d)!==null}
function description(p:MapItem){return p.kind==='doctor'?p.item.specialty||'طبيب':'مركز طبي'}
export default function ClinicMap({doctors,centers=[],busy,onBook,onCenter}:{doctors:NearbyDoctor[];centers?:NearbyCenter[];busy:boolean;onBook:(doctor:NearbyDoctor)=>void;onCenter?:(center:NearbyCenter)=>void}){
 const points:MapItem[]=[
  ...doctors.filter(located).map(item=>({kind:'doctor' as const,item,latitude:item.latitude,longitude:item.longitude})),
  ...centers.filter(located).map(item=>({kind:'center' as const,item,latitude:item.latitude,longitude:item.longitude})),
 ].sort((a,b)=>a.item.distanceKm-b.item.distanceKm);
 const [selected,setSelected]=useState<string|null>(null),[failed,setFailed]=useState(false);
 if(!points.length)return null;
 const grouped=new globalThis.Map<string,MapItem[]>();
 for(const d of points){const key=d.latitude+','+d.longitude;const g=grouped.get(key)??[];g.push(d);grouped.set(key,g)}
 const first=points[0]!,active=points.find(d=>d.item.id===selected)??first;
 const sameLocation=grouped.get(active.latitude+','+active.longitude)??[];
 const center:LngLat=[first.longitude,first.latitude];
 const bounds:LngLatBounds=[Math.min(...points.map(d=>d.longitude)),Math.min(...points.map(d=>d.latitude)),Math.max(...points.map(d=>d.longitude)),Math.max(...points.map(d=>d.latitude))];
 const initialViewState=grouped.size===1?{center,zoom:14}:{bounds,padding:{top:70,left:48,right:48,bottom:45}};
 return <PatientPanel><Text style={s.title}>الأطباء والمراكز بالقرب منك</Text>
 {failed?<PatientLine>تعذر تحميل الخريطة. يمكنك اختيار طبيب من القائمة واستخدام الملاحة الخارجية.</PatientLine>:<View style={s.mapFrame}><Map style={s.map} mapStyle="https://tiles.openfreemap.org/styles/positron" attribution onDidFailLoadingMap={()=>setFailed(true)}><Camera initialViewState={initialViewState} maxZoom={17}/>{Array.from(grouped.entries()).map(([key,group])=>{const d=group[0]!;return <Marker key={key} id={d.item.id} lngLat={[d.longitude,d.latitude]} anchor="bottom" onPress={()=>setSelected(d.item.id)}><View style={[s.marker,group.some(item=>item.item.id===active.item.id)&&s.active]}><MedicalIcon name={d.kind==='center'?'centers':'pin'} size={17} color={colors.teal}/><Text numberOfLines={1} style={s.name}>{d.item.name}</Text><Text numberOfLines={1} style={s.specialty}>{description(d)}</Text>{group.length>1&&<Text style={s.specialty}>+{group.length-1} في الموقع</Text>}</View></Marker>})}</Map></View>}
 <Text style={s.attribution}>© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap</Text>
 <View style={s.selection}>{sameLocation.length>1&&sameLocation.map(p=><PatientAction key={p.item.id} label={p.item.name} secondary disabled={busy} onPress={()=>setSelected(p.item.id)}/>)}<Text style={s.title}>{active.item.name}</Text><PatientLine>{description(active)}</PatientLine>{active.kind==='doctor'?<PatientAction label="حجز موعد" icon="bookings" disabled={busy} onPress={()=>onBook(active.item)}/>:<PatientAction label="عرض أطباء المركز" icon="centers" disabled={busy||!onCenter} onPress={()=>onCenter?.(active.item)}/>}<ClinicNavigation point={active} disabled={busy}/></View></PatientPanel>
}
const s=StyleSheet.create({mapFrame:{height:320,borderRadius:18,overflow:'hidden',backgroundColor:colors.pale},map:{flex:1},title:{fontWeight:'800',fontSize:17,textAlign:'right',color:colors.ink},marker:{maxWidth:155,backgroundColor:'white',borderColor:'#a3c5d3',borderWidth:1,borderRadius:12,padding:6,alignItems:'center',gap:2},active:{borderColor:colors.teal,borderWidth:2},name:{fontSize:12,fontWeight:'800',color:colors.ink},specialty:{fontSize:10,color:colors.muted},attribution:{fontSize:10,color:colors.muted,textAlign:'center'},selection:{gap:8,padding:12,borderRadius:15,backgroundColor:colors.bg}});
