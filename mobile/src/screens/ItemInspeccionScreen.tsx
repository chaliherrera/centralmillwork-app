import React, { useCallback, useState } from 'react'
import { View, Text, StyleSheet, ScrollView, Pressable, Alert, Image } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useNavigation, useRoute, useFocusEffect, RouteProp } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import {
  scheduleService, InstallItem, PunchItem, TipoObservacion, TIPOS_OBSERVACION, tipoLabel,
} from '../services/schedule'
import type { RootStackParamList } from '../navigation/types'
import { tomarFoto, etiquetaItem } from '../utils/tomarFoto'
import {
  Screen, Toolbar, SectionHeader, StatusDot, PrimaryButton, GhostButton, Field, Icon,
  BottomSheet, Toast, Spinner, ContextualAction, Chips, color, font, size, space,
} from '../ui'

type Nav = NativeStackNavigationProp<RootStackParamList>

// Inspección de UN ítem (Chali 2026-12-07): el ítem es la unidad de trabajo.
// 1) Fotos de inspección. 2) Observaciones (daño / imperfección / error de instalación),
// cada una con foto + descripción → punch list. 3) "Terminar ítem y enviar al PM": el
// ítem queda inspeccionado (aunque tenga observaciones) y al PM le llega UN resumen.
// En la próxima visita: "Marcar arreglado" en cada observación y volver a enviar.
export default function ItemInspeccionScreen() {
  const nav = useNavigation<Nav>()
  const insets = useSafeAreaInsets()
  const { params } = useRoute<RouteProp<RootStackParamList, 'ItemInspeccion'>>()
  const { proyecto, opId } = params
  const [item, setItem] = useState<InstallItem | null>(null)
  const [obs, setObs] = useState<PunchItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<string | null>(null)
  const [toast, setToast] = useState('')
  // Nueva observación
  const [nuevaOpen, setNuevaOpen] = useState(false)
  const [tipo, setTipo] = useState<TipoObservacion>('dano')
  const [desc, setDesc] = useState('')
  // Arreglar una observación
  const [arreglando, setArreglando] = useState<PunchItem | null>(null)
  const [notaArreglo, setNotaArreglo] = useState('')

  const recargar = useCallback(async () => {
    try {
      const [items, punch] = await Promise.all([
        scheduleService.getItems(proyecto.proyecto_id),
        scheduleService.getPunch(proyecto.proyecto_id),
      ])
      setItem(items.find((i) => i.op_id === opId) ?? null)
      setObs(punch.filter((p) => p.op_id === opId))
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'No se pudieron cargar los datos')
    } finally { setLoading(false) }
  }, [proyecto.proyecto_id, opId])

  useFocusEffect(useCallback(() => { recargar() }, [recargar]))

  const etiqueta = item ? etiquetaItem(item.numero_item, item.nombre_item) : 'Ítem'
  const abiertas = obs.filter((o) => o.estado === 'abierto').length

  // ── Fotos de inspección ──
  const sacarFoto = async () => {
    const uri = await tomarFoto()
    if (!uri) return
    setBusy('foto')
    try {
      const r = await scheduleService.agregarFotoItem(proyecto.proyecto_id, opId, uri)
      if (r.queued) Alert.alert('Guardado sin señal', 'La foto se enviará al reconectar.')
      else await recargar()
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'No se pudo guardar la foto')
    } finally { setBusy(null) }
  }

  // ── Nueva observación (foto + descripción obligatorias) ──
  const guardarObservacion = async () => {
    const d = desc.trim()
    if (!d) { Alert.alert('Falta descripción', 'Describí qué encontraste.'); return }
    const uri = await tomarFoto()
    if (!uri) return
    setBusy('obs')
    try {
      const r = await scheduleService.crearPunch(proyecto.proyecto_id, d, undefined, uri, { opId, tipo })
      setNuevaOpen(false); setDesc(''); setTipo('dano')
      if (r.queued) Alert.alert('Guardado sin señal', 'La observación se enviará al reconectar.')
      else { await recargar(); setToast('Observación agregada al punch list') }
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'No se pudo guardar la observación')
    } finally { setBusy(null) }
  }

  // ── Marcar arreglado (próxima visita) ──
  const marcarArreglado = async () => {
    const o = arreglando
    if (!o) return
    const uri = await tomarFoto()
    if (!uri) return
    setArreglando(null); setBusy(`arr-${o.id}`)
    try {
      const r = await scheduleService.resolverPunch(proyecto.proyecto_id, o.id, uri, notaArreglo.trim() || undefined)
      if (r.queued) Alert.alert('Guardado sin señal', 'Se enviará al reconectar.')
      else { await recargar(); setToast('Marcado como arreglado') }
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'No se pudo marcar como arreglado')
    } finally { setBusy(null) }
  }

  // ── Terminar ítem y enviar al PM ──
  const enviar = async () => {
    setBusy('enviar')
    try {
      const r = await scheduleService.enviarItem(proyecto.proyecto_id, opId)
      if (r.queued) Alert.alert('Guardado sin señal', 'El resumen del ítem se enviará al PM al reconectar.', [{ text: 'OK', onPress: () => nav.goBack() }])
      else Alert.alert('Enviado al PM', `${etiqueta} quedó inspeccionado${abiertas ? ` con ${abiertas} observación(es) abierta(s)` : ''}.`, [{ text: 'OK', onPress: () => nav.goBack() }])
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.message || 'No se pudo enviar')
    } finally { setBusy(null) }
  }

  if (loading) return <Screen><Toolbar title="Ítem" subtitle={proyecto.codigo} onBack={() => nav.goBack()} /><View style={{ flex: 1, paddingTop: insets.top + 62 }}><Spinner /></View></Screen>

  return (
    <Screen edges={['bottom']}>
      <Toolbar title={etiqueta} subtitle={`${proyecto.codigo} · ${item?.numero_orden ?? ''}`} onBack={() => nav.goBack()} />
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 62 }]} showsVerticalScrollIndicator={false}>
        <View style={styles.acciones}>
          <Pressable onPress={() => nav.navigate('PlanosObra', { proyectoId: proyecto.proyecto_id, codigo: proyecto.codigo })} style={({ pressed }) => [styles.accBtn, pressed && { opacity: 0.6 }]}>
            <Icon name="doc" size={17} color={color.muted} strokeWidth={1.8} />
            <Text style={styles.accText}>Planos</Text>
          </Pressable>
        </View>

        <View style={{ marginTop: 10 }}>
          {item?.instalado
            ? (abiertas
              ? <StatusDot colorOverride={color.coral} label={`Inspeccionado · ${abiertas} observación(es) abierta(s)`} />
              : <StatusDot colorOverride={color.green} label={`Inspeccionado${item.instalado_at ? ` ${item.instalado_at}` : ''}`} />)
            : <StatusDot colorOverride={color.muted} label="Sin inspeccionar" />}
        </View>

        {/* 1. Fotos de inspección */}
        <SectionHeader title="Fotos de inspección" count={item?.fotos.length || undefined} style={styles.section} />
        <Text style={styles.hint}>Sacá las fotos que muestran cómo quedó instalado.</Text>
        <View style={styles.thumbs}>
          {(item?.fotos ?? []).map((f, i) => <Image key={`f-${i}`} source={{ uri: f }} style={styles.thumb} />)}
          <Pressable style={styles.addThumb} onPress={sacarFoto} disabled={busy === 'foto'}>
            <Icon name={busy === 'foto' ? 'refresh' : 'camera'} size={20} color={color.gold} strokeWidth={1.8} />
          </Pressable>
        </View>

        {/* 2. Observaciones */}
        <SectionHeader title="Observaciones" count={obs.length || undefined} style={styles.section} />
        <Text style={styles.hint}>Daños, imperfecciones o errores de instalación. Cada una entra al punch list.</Text>
        {obs.map((o) => (
          <Pressable key={o.id} onPress={() => { setNotaArreglo(''); setArreglando(o) }} style={({ pressed }) => [styles.obsRow, pressed && { opacity: 0.6 }]}>
            {o.foto_problema_url ? <Image source={{ uri: o.foto_problema_url }} style={styles.obsThumb} /> : <View style={[styles.obsThumb, { backgroundColor: color.stripeA }]} />}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.obsTipo}>{tipoLabel(o.tipo)}</Text>
              <Text style={styles.obsDesc} numberOfLines={2}>{o.descripcion}</Text>
              <View style={{ marginTop: 6 }}>
                {o.estado === 'resuelto'
                  ? <StatusDot colorOverride={color.green} label="Arreglado" />
                  : <StatusDot colorOverride={color.coral} label="Abierta" />}
              </View>
            </View>
            <Icon name="chevron" size={16} color="#6E665C" strokeWidth={1.8} />
          </Pressable>
        ))}
        <View style={{ marginTop: 14 }}>
          <GhostButton label="+ Agregar observación" onPress={() => { setDesc(''); setTipo('dano'); setNuevaOpen(true) }} />
        </View>
      </ScrollView>

      <ContextualAction
        label={item?.instalado ? 'Enviar actualización al PM' : 'Terminar ítem y enviar al PM'}
        kicker={abiertas ? `${abiertas} observación(es) abierta(s)` : 'Inspección del ítem'}
        onPress={enviar} disabled={busy === 'enviar'} />

      {/* Nueva observación */}
      <BottomSheet visible={nuevaOpen} onClose={() => setNuevaOpen(false)}>
        <View style={{ gap: 14, paddingBottom: 8 }}>
          <Text style={styles.sheetTitle}>Nueva observación</Text>
          <Chips options={TIPOS_OBSERVACION} value={tipo} onChange={setTipo} />
          <Field label="Descripción" placeholder="Ej. Rayón en la tapa, puerta desalineada…" value={desc} onChangeText={setDesc} multiline />
          <PrimaryButton label="Tomar foto y guardar" icon="camera" onPress={guardarObservacion} disabled={busy === 'obs'} />
        </View>
      </BottomSheet>

      {/* Detalle / arreglo de una observación */}
      <BottomSheet visible={!!arreglando} onClose={() => setArreglando(null)}>
        {arreglando ? (
          <View style={{ paddingBottom: 8 }}>
            <Text style={styles.obsTipo}>{tipoLabel(arreglando.tipo)}</Text>
            <Text style={[styles.sheetTitle, { marginTop: 6 }]}>{arreglando.descripcion}</Text>
            {arreglando.foto_problema_url ? <Image source={{ uri: arreglando.foto_problema_url }} style={styles.sheetPhoto} /> : null}
            {arreglando.estado === 'resuelto' ? (
              <View>
                {arreglando.nota_resuelto ? <Text style={styles.sheetNota}>Arreglo: {arreglando.nota_resuelto}</Text> : null}
                {arreglando.foto_resuelto_url ? <Image source={{ uri: arreglando.foto_resuelto_url }} style={styles.sheetPhoto} /> : null}
                <GhostButton label="Cerrar" onPress={() => setArreglando(null)} />
              </View>
            ) : (
              <View style={{ gap: 12, marginTop: 14 }}>
                <Field placeholder="Nota del arreglo (opcional)…" value={notaArreglo} onChangeText={setNotaArreglo} multiline />
                <PrimaryButton label="Foto del arreglo y marcar arreglado" icon="check" onPress={marcarArreglado} />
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
  content: { paddingHorizontal: space.margin, paddingBottom: 150 },
  acciones: { flexDirection: 'row', gap: 20, paddingTop: 14, paddingBottom: 6 },
  accBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 6 },
  accText: { fontFamily: font.bodyMed, fontSize: size.secondary, color: color.muted },
  section: { marginTop: space.gapXl, marginBottom: 10 },
  hint: { fontFamily: font.body, fontSize: size.secondary, color: color.muted, lineHeight: size.secondary * 1.5 },
  thumbs: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  thumb: { width: 76, height: 76, borderRadius: 10 },
  addThumb: { width: 76, height: 76, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: color.gold, alignItems: 'center', justifyContent: 'center' },
  obsRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  obsThumb: { width: 56, height: 56, borderRadius: 8 },
  obsTipo: { fontFamily: font.bodySemi, fontSize: size.status, color: color.gold },
  obsDesc: { fontFamily: font.bodyMed, fontSize: size.row, color: color.ink, marginTop: 2 },
  sheetTitle: { fontFamily: font.titleSemi, fontSize: size.sheetTitle, color: color.ink },
  sheetPhoto: { width: '100%', height: 160, borderRadius: 14, marginTop: 14, backgroundColor: color.stripeA },
  sheetNota: { fontFamily: font.body, fontSize: size.body, color: color.ink2, marginTop: 12, marginBottom: 8, lineHeight: size.body * 1.5 },
})
