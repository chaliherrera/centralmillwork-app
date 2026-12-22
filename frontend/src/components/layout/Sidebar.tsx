import { NavLink } from 'react-router-dom'
import {
  LayoutDashboard, FolderOpen, ShoppingCart,
  Package, Truck, Users, ChevronLeft, ChevronRight, ShieldCheck,
  Factory, Inbox, Beaker, Layers, FileSignature, DraftingCompass, ClipboardList, Wallet, Send, Ruler,
  Route as RouteIcon, FileText, MonitorSmartphone,
} from 'lucide-react'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { useAuth } from '@/context/AuthContext'
import { useTheme } from '@/context/ThemeContext'
import { ingenieriaService } from '@/services/ingenieria'
import type { UserRole } from '@/types'

// Rols de ruta que cuenta el badge "te toca: N" de cada página con escritorio.
const BADGE_ROLS: Record<string, string[]> = {
  '/estimados': ['estimacion'], '/ingenieria': ['ingenieria', 'field'], '/field': ['field'],
  '/mtos': ['compras'], '/produccion': ['produccion', 'instalacion'], '/logistica': ['logistica'], '/pm': ['externo'],
}

interface NavItem {
  to: string
  label: string
  icon: React.ElementType
  roles: UserRole[]
  // Etiqueta distinta según el rol que mira (misma ruta, mismo tablero). Se usa para
  // que el PM siga viendo "PM" y el Scheduler vea "Scheduler" en el escritorio /pm.
  labelByRole?: Partial<Record<UserRole, string>>
}

// VIEWER (agregado 2026-07-17): rol de solo lectura. Ve todos los módulos
// operativos que representan el flujo del negocio, pero NO ve Tareas (inbox
// personal de ADMIN, no aplica a observador) ni Usuarios (gestión sensible).
const NAV_ITEMS: NavItem[] = [
  { to: '/',               label: 'Dashboard',         icon: LayoutDashboard, roles: ['ADMIN','PROCUREMENT','PROJECT_MANAGEMENT','SCHEDULER','PRODUCTION','SHOP_MANAGER','VIEWER'] },
  // Journey (ex "Schedule"): vista de cartera. La ven los mismos roles que veían "Schedule"
  // en producción (PM, Shop, Ingeniería, Viewer) + el nuevo Scheduler. Solo cambió el nombre.
  { to: '/schedule',       label: 'Journey',            icon: RouteIcon,       roles: ['ADMIN','PROJECT_MANAGEMENT','SCHEDULER','SHOP_MANAGER','ENGINEERING','VIEWER'] },
  { to: '/proyectos',      label: 'Proyectos',          icon: FolderOpen,      roles: ['ADMIN','PROCUREMENT','PROJECT_MANAGEMENT','SCHEDULER','SHOP_MANAGER','ENGINEERING','VIEWER'] },
  { to: '/informes',       label: 'Informes',           icon: FileText,        roles: ['ADMIN','PROCUREMENT','PROJECT_MANAGEMENT','SCHEDULER','SHOP_MANAGER','VIEWER'] },
  { to: '/estimados',      label: 'Estimados',          icon: FileSignature,   roles: ['ADMIN','PROJECT_MANAGEMENT','ESTIMADOS'] },
  { to: '/ingenieria',     label: 'Ingeniería',         icon: DraftingCompass, roles: ['ADMIN','ENGINEERING','PROJECT_MANAGEMENT','SCHEDULER'] },
  { to: '/pm',             label: 'Scheduler',          icon: ClipboardList,   roles: ['ADMIN','PROJECT_MANAGEMENT','SCHEDULER'], labelByRole: { PROJECT_MANAGEMENT: 'PM' } },
  { to: '/portal-console', label: 'Portal cliente',     icon: MonitorSmartphone, roles: ['ADMIN','PROJECT_MANAGEMENT','SCHEDULER'] },
  { to: '/finanzas',       label: 'Finanzas',           icon: Wallet,          roles: ['ADMIN','CONTABILIDAD'] },
  { to: '/logistica',      label: 'Logística',          icon: Send,            roles: ['ADMIN','LOGISTICA','PROJECT_MANAGEMENT','SCHEDULER'] },
  { to: '/field',          label: 'Campo',              icon: Ruler,           roles: ['ADMIN','FIELD','ENGINEERING','PROJECT_MANAGEMENT','SCHEDULER'] },
  { to: '/ordenes-compra', label: 'Órdenes de Compra',  icon: ShoppingCart,    roles: ['ADMIN','PROCUREMENT','PROJECT_MANAGEMENT','SCHEDULER','PRODUCTION','CONTABILIDAD','VIEWER'] },
  { to: '/materiales',     label: 'Materiales MTO',     icon: Package,         roles: ['ADMIN','PROCUREMENT','PROJECT_MANAGEMENT','SCHEDULER','PRODUCTION','ENGINEERING','VIEWER'] },
  { to: '/mtos',           label: 'Control MTOs',       icon: Layers,          roles: ['ADMIN','PROCUREMENT','VIEWER'] },
  { to: '/recepciones',    label: 'Recepciones',        icon: Truck,           roles: ['ADMIN','PROCUREMENT','PRODUCTION','SHOP_MANAGER','SCHEDULER','VIEWER'] },
  { to: '/proveedores',    label: 'Proveedores',        icon: Users,           roles: ['ADMIN','PROCUREMENT','VIEWER'] },
  { to: '/produccion',     label: 'Producción',         icon: Factory,         roles: ['ADMIN','SHOP_MANAGER','VIEWER'] },
  { to: '/muestras',       label: 'Muestras',           icon: Beaker,          roles: ['ADMIN','SCHEDULER','ENGINEERING','SHOP_MANAGER','PROCUREMENT','VIEWER'] },
  { to: '/tareas',         label: 'Tareas',             icon: Inbox,           roles: ['ADMIN','PROCUREMENT','SHOP_MANAGER','ENGINEERING','PROJECT_MANAGEMENT','SCHEDULER'] },
  { to: '/usuarios',       label: 'Usuarios',           icon: ShieldCheck,     roles: ['ADMIN'] },
]

export default function Sidebar() {
  const { user } = useAuth()
  const { theme, setTheme } = useTheme()
  const [collapsed, setCollapsed] = useState(false)
  const isGlass = theme === 'glass'

  // Badge "te toca: N" por página con escritorio (refresca cada 60s).
  const { data: resumen } = useQuery({
    queryKey: ['escritorio-resumen'],
    queryFn: () => ingenieriaService.escritorioResumen().then((r) => r.data),
    refetchInterval: 60_000,          // alineado con la lista del escritorio (mismo cadence)
    refetchOnWindowFocus: true,
    refetchOnMount: 'always',
    staleTime: 0,
  })
  const badgeDe = (to: string) => (BADGE_ROLS[to] ?? []).reduce((s, r) => s + (resumen?.[r] ?? 0), 0)

  const visibleItems = NAV_ITEMS.filter(
    (item) => !user || item.roles.includes(user.rol)
  )

  return (
    <aside
      className={clsx(
        'flex flex-col h-full text-white transition-all duration-200',
        collapsed ? 'w-16' : 'w-60',
        isGlass ? '' : 'bg-forest-700',
      )}
      style={isGlass ? {
        background: 'rgba(20,18,14,0.55)',
        backdropFilter: 'blur(32px) saturate(200%)',
        WebkitBackdropFilter: 'blur(32px) saturate(200%)',
        borderRight: '0.5px solid rgba(255,255,250,0.10)',
      } : undefined}
    >
      {/* Logo */}
      <div className={clsx(
        'flex items-center justify-between h-16 px-4',
        isGlass ? 'border-b border-[rgba(255,255,250,0.08)]' : 'border-b border-forest-600',
      )}>
        {!collapsed && (
          <div className="flex items-center overflow-hidden">
            <img
              src="/logo_cm_sidebar.png"
              alt="Central Millwork"
              className="h-9 w-auto object-contain"
            />
          </div>
        )}
        <button
          onClick={() => setCollapsed(!collapsed)}
          className={clsx(
            'p-1.5 rounded-md transition-colors ml-auto',
            isGlass ? 'hover:bg-[rgba(255,255,250,0.08)]' : 'hover:bg-forest-600',
          )}
          title={collapsed ? 'Expandir' : 'Colapsar'}
        >
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </div>

      {/* Navigation */}
      <nav className="flex-1 py-5 space-y-0.5 px-3 overflow-y-auto">
        {visibleItems.map(({ to, label: baseLabel, icon: Icon, labelByRole }) => {
          const label = (user && labelByRole?.[user.rol]) || baseLabel
          return (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            title={collapsed ? label : undefined}
            className={({ isActive }) =>
              clsx(
                'relative flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors duration-100',
                isActive
                  ? (isGlass
                      ? 'text-white'
                      : 'bg-gold-500 text-white shadow-sm')
                  : (isGlass
                      ? 'text-[rgba(255,255,250,0.78)] hover:bg-[rgba(255,255,250,0.06)] hover:text-white'
                      : 'text-forest-100 hover:bg-forest-600 hover:text-white'),
              )
            }
            style={({ isActive }: { isActive: boolean }) =>
              isActive && isGlass
                ? {
                    background: 'rgba(255,255,250,0.10)',
                    border: '0.5px solid rgba(255,255,250,0.18)',
                    boxShadow: 'inset 1px 1.5px 1px rgba(255,255,255,0.18)',
                  }
                : undefined
            }
          >
            <Icon size={18} className="shrink-0" />
            {!collapsed && <span className="truncate">{label}</span>}
            {badgeDe(to) > 0 && (collapsed
              ? <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-gold-500" />
              : <span className="ml-auto shrink-0 text-[10px] font-bold rounded-full bg-gold-500 text-white px-1.5 min-w-[18px] text-center leading-[17px]"
                  title="Te toca ahora">{badgeDe(to) > 99 ? '99+' : badgeDe(to)}</span>
            )}
          </NavLink>
          )
        })}
      </nav>

      {/* Footer */}
      <div className={clsx(
        'p-4 space-y-3',
        isGlass ? 'border-t border-[rgba(255,255,250,0.08)]' : 'border-t border-forest-600',
      )}>
        {/* Theme toggle */}
        {!collapsed && (
          <div
            role="group"
            aria-label="Tema visual"
            className={clsx(
              'flex items-center gap-0 rounded-full p-0.5 text-[11px] font-medium',
              isGlass ? 'bg-[rgba(255,255,250,0.06)]' : 'bg-forest-600',
            )}
          >
            <button
              onClick={() => setTheme('paper')}
              className={clsx(
                'flex-1 py-1 rounded-full transition-colors',
                theme === 'paper'
                  ? 'bg-gold-500 text-white shadow-sm'
                  : (isGlass ? 'text-[rgba(255,255,250,0.55)] hover:text-white' : 'text-forest-200 hover:text-white'),
              )}
            >
              Paper
            </button>
            <button
              onClick={() => setTheme('glass')}
              className={clsx(
                'flex-1 py-1 rounded-full transition-colors',
                theme === 'glass'
                  ? 'bg-gold-500 text-white shadow-sm'
                  : (isGlass ? 'text-[rgba(255,255,250,0.55)] hover:text-white' : 'text-forest-200 hover:text-white'),
              )}
            >
              Glass
            </button>
          </div>
        )}

        {!collapsed && (
          <p className={clsx(
            'text-xs text-center',
            isGlass ? 'text-[rgba(255,255,250,0.35)]' : 'text-forest-300',
          )}>v1.0.0 · 2026</p>
        )}
      </div>
    </aside>
  )
}
