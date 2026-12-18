import { ref } from 'vue';

// Ruta del nodo que se está arrastrando en el árbol de archivos. Es estado
// compartido entre todos los FileTreeItem (y el FileTree para soltar en la
// raíz): durante dragover el navegador no deja leer dataTransfer, así que
// los destinos necesitan esta referencia para validar el movimiento.
export const draggedPath = ref('');

// Una carpeta no puede recibir su propio nodo, un ancestro de sí misma, ni
// algo que ya está directamente dentro de ella (no cambiaría nada).
export function canDropInto(targetFolder, sourcePath = draggedPath.value) {
  if (!sourcePath) return false;
  if (targetFolder === sourcePath) return false;
  if (targetFolder.startsWith(`${sourcePath}/`)) return false;
  const currentParent = sourcePath.split('/').slice(0, -1).join('/');
  return currentParent !== targetFolder;
}
