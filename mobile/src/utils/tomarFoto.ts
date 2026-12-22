import { Alert } from 'react-native'
import * as ImagePicker from 'expo-image-picker'

/** Saca una foto con la cámara. Devuelve el uri local o null si se canceló. */
export async function tomarFoto(): Promise<string | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync()
  if (!perm.granted) { Alert.alert('Permiso denegado', 'Necesitás permitir el acceso a la cámara.'); return null }
  try {
    const result = await ImagePicker.launchCameraAsync({ quality: 0.7, allowsEditing: false })
    if (!result.canceled && result.assets?.[0]?.uri) return result.assets[0].uri
    return null
  } catch (err) {
    // Sin cámara (simulador): solo en desarrollo, elegir de la galería para poder ensayar.
    // En los builds de TestFlight/App Store (__DEV__ = false) se mantiene cámara obligatoria.
    if (!__DEV__) throw err
    // 'Compatible' = iOS entrega JPEG (no HEIC, que el navegador del PM no puede mostrar).
    const result = await ImagePicker.launchImageLibraryAsync({
      quality: 0.7, allowsEditing: false,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    })
    if (!result.canceled && result.assets?.[0]?.uri) return result.assets[0].uri
    return null
  }
}

/** "Ítem 4 · Reception desk" (o "Ítem 4" si todavía no tiene nombre cargado). */
export function etiquetaItem(numero: string | null, nombre: string | null): string {
  if (!numero) return 'Sin ítem'
  return `Ítem ${numero}${nombre ? ` · ${nombre}` : ''}`
}
