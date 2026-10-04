import { del, get, set } from 'idb-keyval'

export function profileMediaKey(userId, kind) {
  return `cord-profile-media:${userId}:${kind}`
}

export function saveProfileMedia(userId, kind, file) {
  return set(profileMediaKey(userId, kind), file)
}

export function loadProfileMedia(key) {
  return key ? get(key) : Promise.resolve(null)
}

export function removeProfileMedia(key) {
  return key ? del(key) : Promise.resolve()
}