import React, { useEffect, useState } from 'react'
import { View, Text, StyleSheet, Alert, Image, ScrollView, Pressable } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, useRoute, RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { scheduleService, InstallItem } from '../services/schedule'
import type { RootStackParamList } from '../navigation/types'
import { tomarFoto, etiquetaItem } from '../utils/tomarFoto'
import { Screen, Toolbar, Field, PrimaryButton, Icon, color, font, size, space } from '../ui'

type Nav = NativeStackNavigationProp<RootStackParamList>

// Daño encontrado al inspeccionar → entra al punch list (atado al ítem) y le llega al PM.
// Se abre desde el botón de cada ítem (ítem ya elegido) o desde arriba (elegir ítem o
// "No es de un ítem", ej. una pared o el piso).
export default function ReporteObraScreen() {
  const nav = useNavigation<Nav>()
  const insets = useSafeAreaInsets()
  const { params } = useRoute<RouteProp<RootStackParamList, 'ReporteObra'>>()
  const [descripcion, setDescripcion] = useState('')
  const [foto, setFoto] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [items, setItems] = useState<InstallItem[]>([])
  const [opId, setOpId] = useState<number | null>(params.opId ?? null)
  const fijo = params.opId != null

  useEffect(() => {
    if (fijo) return
    scheduleService.getItems(params.proyectoId).then(setItems).catch(() => setItems([]))
  }, [fijo, params.proyectoId])

  const sacarFoto = async () => {
    const uri = await tomarFoto()
    if (uri) setFoto(uri)
  }

  const enviar = async () => {
    const desc = descripcion.trim()
    if (!desc) { Alert.alert('Falta descripción', 'Describí el daño o la falla.'); return }
    setEnviando(true)
    try {
      const r = await scheduleService.reporteObra(params.proyectoId, desc, foto || undefined, opId ?? undefined)
      Alert.alert(
        r.queued ? 'Guardado sin señal' : 'Agregado al punch list',
        r.queued ? 'Se enviará al reconectar.' : `Quedó en el punch list y se avisó al PM de ${params.codigo}.`,
        [{ text: 'OK', onPress: () => nav.goBack() }]
      )
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'No se pudo enviar el reporte')
    } finally { setEnviando(false) }
  }

  return (
    <Screen edges={['bottom']}>
      <Toolbar title="Reportar daño" subtitle={`${params.codigo} · ${params.nombre}`} onBack={() => nav.goBack()} />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 62 }]} showsVerticalScrollIndicator={false}>
        <Text style={styles.aviso}>El daño entra al punch list y le llega al PM del proyecto con la foto.</Text>

        <Text style={styles.label}>Ítem</Text>
        {fijo ? (
          <Text style={styles.itemFijo}>{params.itemLabel ?? 'Ítem'}</Text>
        ) : (
          <View style={styles.chips}>
            <Chip label="No es de un ítem" active={opId === null} onPress={() => setOpId(null)} />
            {items.map((it) => (
              <Chip key={it.op_id} label={etiquetaItem(it.numero_item, it.nombre_item)}
                active={opId === it.op_id} onPress={() => setOpId(it.op_id)} />
            ))}
          </View>
        )}

        <Field label="¿Qué encontraste?" value={descripcion} onChangeText={setDescripcion} multiline
          placeholder="Ej. Rayón en la tapa, puerta desalineada, falta un tirador…" style={{ marginTop: 20 }} />

        {foto ? <Image source={{ uri: foto }} style={styles.preview} /> : null}
        <Pressable onPress={sacarFoto} style={({ pressed }) => [styles.fotoBtn, pressed && { opacity: 0.6 }]}>
          <Icon name="camera" size={18} color={color.muted} strokeWidth={1.8} />
          <Text style={styles.fotoText}>{foto ? 'Cambiar foto' : 'Agregar foto'}</Text>
        </Pressable>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <PrimaryButton label="Agregar al punch list" icon="alert" onPress={enviar} loading={enviando} tall />
      </View>
    </Screen>
  )
}

function Chip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.chip, active && styles.chipOn, pressed && { opacity: 0.7 }]}>
      <Text style={[styles.chipText, active && { color: color.onGold }]}>{label}</Text>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.margin, paddingBottom: 40 },
  aviso: { fontFamily: font.body, fontSize: size.secondary, color: color.muted, lineHeight: size.secondary * 1.55, marginTop: 14 },
  label: { fontFamily: font.bodyMed, fontSize: size.status, color: color.mutedStrong, marginTop: 20, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 },
  itemFijo: { fontFamily: font.bodyMed, fontSize: size.row, color: color.ink },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'rgba(245,240,232,0.2)' },
  chipOn: { backgroundColor: color.gold, borderColor: color.gold },
  chipText: { fontFamily: font.bodyMed, fontSize: size.status, color: color.muted },
  preview: { width: '100%', height: 180, borderRadius: 14, marginTop: 16, backgroundColor: color.stripeA },
  fotoBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 52, marginTop: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth * 2, borderColor: 'rgba(245,240,232,0.14)' },
  fotoText: { fontFamily: font.bodyMed, fontSize: size.body, color: color.muted },
  footer: { paddingHorizontal: space.margin, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
})
