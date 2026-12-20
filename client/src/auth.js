
export function getToken() {
  return localStorage.getItem('token')
}

export function getStoredUser() {
  try {
    return JSON.parse(localStorage.getItem('user'))
  } catch {
    return null
  }
}

export function dashboardPathFor(role) {
  if (role === 'admin') {
    return '/admin/dashboard'
  }
  if (role === 'staff') {
    return '/staff/dashboard'
  }
  return '/student/dashboard'
}

export function roleCrumb(role) {
  const labels = { student: 'Student', staff: 'Staff', admin: 'Admin' }
  return { label: labels[role] || 'Student', to: dashboardPathFor(role) }
}
