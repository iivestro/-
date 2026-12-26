import {SafeAreaView} from 'react-native-safe-area-context';
import {PatientAuthPreview} from '../src/auth-preview';
import {colors} from '@hader/mobile-shared/design';

export default function Home(){
 return <SafeAreaView style={{flex:1,backgroundColor:colors.bg}}><PatientAuthPreview initialMode="login"/></SafeAreaView>;
}
