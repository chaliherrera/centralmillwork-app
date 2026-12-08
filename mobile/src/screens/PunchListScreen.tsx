import React, { useCallback, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, Pressable, Alert, Image } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import * as FileSystem from 'expo-file-system/legacy'
import * as Sharing from 'expo-sharing'
import { useNavigation, useRoute, useFocusEffect, RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { scheduleService, PunchItem, tipoLabel } from '../services/schedule'
import type { RootStackParamList } from '../navigation/types'
import { tomarFoto, etiquetaItem } from '../utils/tomarFoto'
import {
  Screen, Toolbar, SectionHeader, StatusDot, PrimaryButton, GhostButton, Field, Icon,
  BottomSheet, Toast, Spinner, color, font, size, space,
} from '../ui'

type Nav = NativeStackNavigationProp<RootStackParamList>

// Punch list del proyecto (paso 3). Acá se verifican los arreglos en la próxima visita:
// tocar una observación abierta → foto del arreglo (+ nota) → "arreglada". Si es de un
// ítem, al PM le llega el resumen actualizado de ese ítem (la información va por ítem).
export default function PunchListScreen() {
  const nav = useNavigation<Nav>()
  const insets = useSafeAreaInsets()
  const { params } = useRoute<RouteProp<RootStackParamList, 'PunchList'>>()
  const { proyecto } = params
  const [punch, setPunch] = useState<PunchItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [sel, setSel] = useState<PunchItem | null>(null)
  const [nota, setNota] = useState('')
  const [toast, setToast] = useState('')

  const recargar = useCallback(async () => {
    try { setPunch(await scheduleService.getPunch(proyecto.proyecto_id)) }
    catch (err: any) { Alert.alert('Error', err?.response?.data?.message || 'No se pudo cargar el punch list') }
    finally { setLoading(false) }
  }, [proyecto.proyecto_id])
  useFocusEffect(useCallback(() => { recargar() }, [recargar]))

  const abiertas = punch.filter((p) => p.estado === 'abierto')
  const arregladas = punch.filter((p) => p.estado !== 'abierto')

  const marcarArreglado = async () => {
    const o = sel
    if (!o) return
    const uri = await tomarFoto()
    if (!uri) return
    setSel(null); setBusy(`arr-${o.id}`)
    try {
      const r = await scheduleService.resolverPunch(proyecto.proyecto_id, o.id, uri, nota.trim() || undefined)
      if (o.op_id) await scheduleService.enviarItem(proyecto.proyecto_id, o.op_id)
      if (r.queued) Alert.alert('Guardado sin señal', 'Se enviará al reconectar.')
      else { await recargar(); setToast(o.op_id ? 'Arreglada · se avisó al PM' : 'Marcada como arreglada') }
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'No se pudo marcar como arreglada')
    } finally { setBusy(null) }
  }

  // Planilla del punch list (una fila por observación, con links a las fotos) por la hoja
  // de compartir del iPhone: mail, WhatsApp, Archivos… (ej. para el subcontratista).
  const compartirCsv = async () => {
    setBusy('csv')
    try {
      const csv = await scheduleService.getPunchCsv(proyecto.proyecto_id)
      const uri = `${FileSystem.documentDirectory}punch-${proyecto.codigo}.csv`
      await FileSystem.writeAsStringAsync(uri, csv, { encoding: FileSystem.EncodingType.UTF8 })
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: `Punch list ${proyecto.codigo}` })
      } else { Alert.alert('No disponible', 'Compartir no está disponible en este dispositivo.') }
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'No se pudo armar la planilla')
    } finally { setBusy(null) }
  }

  const fila = (o: PunchItem) => (
    <Pressable key={o.id} onPress={() => { setNota(''); setSel(o) }} style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}>
      {o.foto_problema_url ? <Image source={{ uri: o.foto_problema_url }} style={styles.thumb} /> : <View style={[styles.thumb, { backgroundColor: color.stripeA }]} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={styles.tag}>{o.op_id ? `${etiquetaItem(o.numero_item, o.nombre_item)} · ` : 'General · '}{tipoLabel(o.tipo)}</Text>
        <Text style={styles.desc} numberOfLines={2}>{o.descripcion}</Text>
        <View style={{ marginTop: 6 }}>
          {o.estado === 'abierto'
            ? <StatusDot colorOverride={color.coral} label={busy === `arr-${o.id}` ? 'Guardando…' : 'Abierta'} />
            : <StatusDot colorOverride={color.green} label="Arreglada" />}
        </View>
      </View>
      <Icon name="chevron" size={16} color="#6E665C" strokeWidth={1.8} />
    </Pressable>
  )

  if (loading) return <Screen><Toolbar title="Punch list" subtitle={proyecto.codigo} onBack={() => nav.goBack()} /><View style={{ flex: 1, paddingTop: insets.top + 62 }}><Spinner /></View></Screen>

  return (
    <Screen edges={['bottom']}>
      <Toolbar title="Punch list" subtitle={`${proyecto.codigo} · ${abiertas.length} abierta(s) de ${punch.length}`} onBack={() => nav.goBack()} />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 62 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.tools}>
          <Text style={[styles.hint, { flex: 1 }]}>
            {punch.length ? 'Tocá una observación abierta para verificar el arreglo (con foto).' : 'Sin observaciones. Se cargan desde cada ítem o con "Observación general".'}
          </Text>
          {punch.length > 0 ? (
            <Pressable onPress={compartirCsv} disabled={busy === 'csv'} style={({ pressed }) => [styles.toolBtn, pressed && { opacity: 0.6 }]}>
              <Icon name="download" size={15} color={color.muted} strokeWidth={1.8} />
              <Text style={styles.toolText}>Compartir planilla</Text>
            </Pressable>
          ) : null}
        </View>

        {abiertas.length > 0 ? <SectionHeader title="Abiertas" count={abiertas.length} style={styles.section} /> : null}
        {abiertas.map(fila)}
        {arregladas.length > 0 ? <SectionHeader title="Arregladas" count={arregladas.length} style={styles.section} /> : null}
        {arregladas.map(fila)}
      </ScrollView>

      <BottomSheet visible={!!sel} onClose={() => setSel(null)}>
        {sel ? (
          <View style={{ paddingBottom: 8 }}>
            <Text style={styles.tag}>{sel.op_id ? `${etiquetaItem(sel.numero_item, sel.nombre_item)} · ` : 'General · '}{tipoLabel(sel.tipo)}</Text>
            <Text style={[styles.sheetTitle, { marginTop: 6 }]}>{sel.descripcion}</Text>
            {sel.foto_problema_url ? <Image source={{ uri: sel.foto_problema_url }} style={styles.photo} /> : null}
            {sel.estado !== 'abierto' ? (
              <View>
                {sel.nota_resuelto ? <Text style={styles.nota}>Arreglo: {sel.nota_resuelto}</Text> : null}
                {sel.foto_resuelto_url ? <Image source={{ uri: sel.foto_resuelto_url }} style={styles.photo} /> : null}
                <GhostButton label="Cerrar" onPress={() => setSel(null)} />
              </View>
            ) : (
              <View style={{ gap: 12, marginTop: 14 }}>
                <Field placeholder="Nota del arreglo (opcional)…" value={nota} onChangeText={setNota} multiline />
                <PrimaryButton label="Foto del arreglo y marcar arreglada" icon="check" onPress={marcarArreglado} />
                {sel.op_id ? <GhostButton label="Ver el ítem" onPress={() => { const op = sel.op_id!; setSel(null); nav.navigate('ItemInspeccion', { proyecto, opId: op }) }} /> : null}
              </View>
            )}
          </View>
        ) : null}
      </BottomSheet>

      {toast ? <Toast message={toast} onDone={() => setToast('')} /> : null}
    </Screen>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: space.margin, paddingBottom: 60 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 16 },
  toolBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 },
  toolText: { fontFamily: font.bodyMed, fontSize: size.status, color: color.muted },
  hint: { fontFamily: font.body, fontSize: size.secondary, color: color.muted, lineHeight: size.secondary * 1.5 },
  section: { marginTop: space.gapXl, marginBottom: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  thumb: { width: 56, height: 56, borderRadius: 8 },
  tag: { fontFamily: font.bodySemi, fontSize: size.status, color: color.gold },
  desc: { fontFamily: font.bodyMed, fontSize: size.row, color: color.ink, marginTop: 2 },
  sheetTitle: { fontFamily: font.titleSemi, fontSize: size.sheetTitle, color: color.ink },
  photo: { width: '100%', height: 160, borderRadius: 14, marginTop: 14, backgroundColor: color.stripeA },
  nota: { fontFamily: font.body, fontSize: size.body, color: color.ink2, marginTop: 12, marginBottom: 8, lineHeight: size.body * 1.5 },
})
