import {SafeAreaView} from 'react-native-safe-area-context';
import {colors} from '@hader/mobile-shared/design';
import {ProAuth} from '../src/auth';

export default function Home(){
  return <SafeAreaView style={{flex:1,backgroundColor:colors.bg}}><ProAuth portal="auto"/></SafeAreaView>;
}
