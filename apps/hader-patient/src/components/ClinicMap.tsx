import {useState} from 'react';
import {View,Text,StyleSheet} from 'react-native';
import {Map,Camera,Marker,type LngLat,type LngLatBounds} from '@maplibre/maplibre-react-native';
import type {NearbyDoctor} from '@hader/mobile-shared/patient';
import {MedicalIcon,PatientLine,PatientPanel,PatientAction,colors} from '@hader/mobile-shared/design';
import {clinicNavigationLinks,ClinicNavigation} from './ClinicNavigation';

type LocatedDoctor=NearbyDoctor&{latitude:number;longitude:number};
function located(d:NearbyDoctor):d is LocatedDoctor{return clinicNavigationLinks(d)!==null}
export default function ClinicMap({doctors,busy,onBook}:{doctors:NearbyDoctor[];busy:boolean;onBook:(doctor:NearbyDoctor)=>void}){
 const points=doctors.filter(located);
 const [selected,setSelected]=useState<string|null>(null),[failed,setFailed]=useState(false);
 if(!points.length)return null;
 const grouped=new globalThis.Map<string,LocatedDoctor[]>();
 for(const d of points){const key=d.latitude+','+d.longitude;const g=grouped.get(key)??[];g.push(d);grouped.set(key,g)}
 const first=points[0]!,active=points.find(d=>d.id===selected)??first;
 const center:LngLat=[first.longitude,first.latitude];
 const bounds:LngLatBounds=[Math.min(...points.map(d=>d.longitude)),Math.min(...points.map(d=>d.latitude)),Math.max(...points.map(d=>d.longitude)),Math.max(...points.map(d=>d.latitude))];
 const initialViewState=grouped.size===1?{center,zoom:14}:{bounds,padding:{top:70,left:48,right:48,bottom:45}};
 return <PatientPanel><Text style={s.title}>الأطباء بالقرب منك</Text>
 {failed?<PatientLine>تعذر تحميل الخريطة. يمكنك اختيار طبيب من القائمة واستخدام الملاحة الخارجية.</PatientLine>:<View style={s.mapFrame}><Map style={s.map} mapStyle="https://tiles.openfreemap.org/styles/positron" attribution onDidFailLoadingMap={()=>setFailed(true)}><Camera initialViewState={initialViewState} maxZoom={17}/>{Array.from(grouped.entries()).map(([key,group])=>{const d=group[0]!;return <Marker key={key} id={d.id} lngLat={[d.longitude,d.latitude]} anchor="bottom" onPress={()=>setSelected(d.id)}><View style={[s.marker,group.some(item=>item.id===active.id)&&s.active]}><MedicalIcon name="pin" size={17} color={colors.teal}/><Text numberOfLines={1} style={s.name}>{d.name}</Text><Text numberOfLines={1} style={s.specialty}>{d.specialty||'طبيب'}</Text>{group.length>1&&<Text style={s.specialty}>+{group.length-1} في الموقع</Text>}</View></Marker>})}</Map></View>}
 <Text style={s.attribution}>© OpenStreetMap contributors · OpenFreeMap</Text>
 <View style={s.selection}><Text style={s.title}>{active.name}</Text><PatientLine>{active.specialty||'التخصص غير محدد'}</PatientLine><PatientAction label="حجز موعد" icon="bookings" disabled={busy} onPress={()=>onBook(active)}/><ClinicNavigation point={active} disabled={busy}/></View></PatientPanel>
}
const s=StyleSheet.create({mapFrame:{height:320,borderRadius:18,overflow:'hidden',backgroundColor:colors.pale},map:{flex:1},title:{fontWeight:'800',fontSize:17,textAlign:'right',color:colors.ink},marker:{maxWidth:155,backgroundColor:'white',borderColor:'#a3c5d3',borderWidth:1,borderRadius:12,padding:6,alignItems:'center',gap:2},active:{borderColor:colors.teal,borderWidth:2},name:{fontSize:12,fontWeight:'800',color:colors.ink},specialty:{fontSize:10,color:colors.muted},attribution:{fontSize:10,color:colors.muted,textAlign:'center'},selection:{gap:8,padding:12,borderRadius:15,backgroundColor:colors.bg}});
