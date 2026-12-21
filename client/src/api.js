import axios from 'axios'

export const API_ORIGIN = import.meta.env.VITE_API_URL || 'http://localhost:5000'

const api = axios.create({
  baseURL: `${API_ORIGIN}/api`,
})

export function imageUrl(fileUrl) {
  if (!fileUrl) return ''
  return /^https?:\/\//i.test(fileUrl) ? fileUrl : `${API_ORIGIN}${fileUrl}`
}

export default api
