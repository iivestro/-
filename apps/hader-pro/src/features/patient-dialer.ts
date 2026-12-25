import {requireNativeModule} from 'expo-modules-core';

type PatientDialer = {
  dialPatient(phone: string): Promise<void>;
};

export async function dialPatient(phone: string): Promise<void> {
  if (!/^07[0-9]{9}$/.test(phone) || phone.length !== 11) {
    throw new Error('رقم الهاتف غير صالح.');
  }

  const native = requireNativeModule<PatientDialer>('HaderVisitMaps');
  await native.dialPatient(phone);
}
