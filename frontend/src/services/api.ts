import axios, { AxiosError } from 'axios'
import toast from 'react-hot-toast'

const BACKEND_URL = import.meta.env.VITE_BACKEND_URL ?? ''

const api = axios.create({
  baseURL: `${BACKEND_URL}/api`,
  headers: { 'Content-Type': 'application/json' },
  timeout: 15000,
})

// Attach JWT token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('cm_token')
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// Global error handling
api.interceptors.response.use(
  (res) => res,
  (error: AxiosError<{ message?: string }>) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('cm_token')
      // Desde la ficha de un paquete (QR) se vuelve ahí después del login.
      const p = window.location.pathname
      window.location.href = p.startsWith('/p/') ? `/login?next=${encodeURIComponent(p)}` : '/login'
      return
    }
    const msg = error.response?.data?.message ?? 'Error de conexión con el servidor'
    toast.error(msg)
    return Promise.reject(error)
  }
)

export default api
