import { defineStore } from 'pinia';
import { ref, computed, nextTick, watch } from 'vue';
import { api } from '@/shared/utils/api';
import { useAuthStore } from '@/shared/stores/auth';
import { useGuestStore } from '@/apps/ide/stores/guest';
import { usePreferencesStore } from '@/shared/stores/preferences';

export const useFilesStore = defineStore('files', () => {
  const files = ref([]); // Lista plana de { id, path, content, is_folder, updated_at }
  // Pestañas abiertas: { key, path, content, isDirty, shared }. La clave es la
  // ruta para los archivos propios; los compartidos por estudiantes (vista
  // docente) usan sharedKey() para que el mismo path de dos alumnos, o de un
  // alumno y del propio docente, no choque.
  const openTabs = ref([]);
  const activeKey = ref('');
  const isLoading = ref(false);
  const autoSaveInterval = ref(null);

  const authStore = useAuthStore();
  const guestStore = useGuestStore();
  const prefs = usePreferencesStore();

  const activeTab = computed(() => {
    return openTabs.value.find(t => t.key === activeKey.value) || null;
  });

  // Ruta del archivo de la pestaña activa (propio o compartido).
  const activePath = computed(() => activeTab.value?.path || '');

  // Los compartidos son de solo lectura: se pueden compilar y ejecutar, pero
  // no editar, guardar ni formatear.
  const activeIsShared = computed(() => Boolean(activeTab.value?.shared));

  const activeFile = computed(() => {
    if (activeIsShared.value) return null;
    return files.value.find(f => f.path === activePath.value && !f.is_folder) || null;
  });

  // Árbol jerárquico computado a partir de la lista plana
  // Igual que buildTreeStructure del frontend anterior: los segmentos
  // intermedios de cada ruta se crean como carpetas aunque no exista una
  // entrada explícita para ellas (plantillas, archivos de invitado, rutas
  // creadas con "a/b/c.c"). Antes, un archivo cuyo padre no estaba en la lista
  // caía a la raíz y el árbol se veía plano.
  const fileTree = computed(() => {
    const root = { children: new Map() };

    for (const item of files.value) {
      const parts = item.path.split('/').filter(Boolean);
      let current = root;

      parts.forEach((part, index) => {
        const isLast = index === parts.length - 1;
        let node = current.children.get(part);
        if (!node) {
          node = {
            name: part,
            path: parts.slice(0, index + 1).join('/'),
            is_folder: isLast ? Boolean(item.is_folder) : true,
            children: new Map()
          };
          current.children.set(part, node);
        }
        if (isLast) {
          // La entrada real (id, content, updated_at) pisa al nodo implícito.
          Object.assign(node, item, { name: part, is_folder: Boolean(item.is_folder) || node.children.size > 0 });
        }
        current = node;
      });
    }

    // Convierte los Map en arrays ordenados por nivel: carpetas primero y
    // luego alfabético por nombre.
    function toArray(map) {
      return [...map.values()]
        .sort((a, b) => {
          if (a.is_folder !== b.is_folder) return a.is_folder ? -1 : 1;
          return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
        })
        .map(node => ({
          ...node,
          children: node.is_folder ? toArray(node.children) : null
        }));
    }

    return toArray(root.children);
  });

  async function fetchFiles() {
    isLoading.value = true;
    try {
      const data = await api.get('files');
      files.value = data.files || [];

      // Si es invitado, respaldar copia en localStorage
      if (authStore.isGuest) {
        guestStore.saveLocalFiles(files.value);
      }

      // Si no hay pestaña activa y hay archivos, abrir el primero
      if (!activeKey.value && files.value.length > 0) {
        const firstC = files.value.find(f => !f.is_folder && f.path.endsWith('.c')) || files.value.find(f => !f.is_folder);
        if (firstC) {
          openFile(firstC.path);
        }
      }
    } catch (e) {
      console.error('[files] Error al cargar archivos:', e);
    } finally {
      isLoading.value = false;
    }
  }

  function openFile(path) {
    const file = files.value.find(f => f.path === path && !f.is_folder);
    if (!file) return;

    const existingTab = openTabs.value.find(t => t.key === path);
    if (!existingTab) {
      ensureTabSlot();
      openTabs.value.push({
        key: file.path,
        path: file.path,
        content: file.content || '',
        isDirty: false,
        shared: null
      });
    }

    activeKey.value = path;
  }

  function ensureTabSlot() {
    const maxTabs = authStore.config.max_open_files || 5;
    if (openTabs.value.length >= maxTabs) {
      throw new Error(`Máximo de ${maxTabs} pestañas abiertas alcanzado. Cierra una para abrir otra.`);
    }
  }

  function sharedKey(studentId, path) {
    return `shared:${studentId}:${path}`;
  }

  // Abre (vista docente) un archivo que compartió un estudiante de sus
  // cursos. El contenido se pide al abrir; la API verifica que el docente
  // esté en el curso del alumno y que el archivo siga compartido.
  async function openSharedFile(course, student, path) {
    const key = sharedKey(student.id, path);
    if (openTabs.value.some(t => t.key === key)) {
      activeKey.value = key;
      return;
    }
    ensureTabSlot();
    const query = new URLSearchParams({ student_id: String(student.id), path });
    const data = await api.get(`shared-files/content?${query}`);
    // Puede haberse abierto mientras llegaba la respuesta (doble click).
    if (!openTabs.value.some(t => t.key === key)) {
      openTabs.value.push({
        key,
        path: data.file.path,
        content: data.file.content || '',
        isDirty: false,
        shared: {
          studentId: student.id,
          studentUsername: student.username,
          courseId: course.id,
          courseName: course.name,
          courseShortName: course.short_name
        }
      });
    }
    activeKey.value = key;
  }

  function closeTab(key) {
    const index = openTabs.value.findIndex(t => t.key === key);
    if (index === -1) return;

    openTabs.value.splice(index, 1);
    if (activeKey.value === key) {
      if (openTabs.value.length > 0) {
        const nextIndex = Math.max(0, index - 1);
        activeKey.value = openTabs.value[nextIndex].key;
      } else {
        activeKey.value = '';
      }
    }
  }

  function updateTabContent(key, newContent) {
    const tab = openTabs.value.find(t => t.key === key);
    if (!tab || tab.shared) return;

    tab.content = newContent;
    const originalFile = files.value.find(f => f.path === tab.path);
    tab.isDirty = Boolean(originalFile && originalFile.content !== newContent);
  }

  async function saveFile(path, content) {
    const tab = openTabs.value.find(t => t.key === path && !t.shared);
    const saveContent = content !== undefined ? content : (tab ? tab.content : '');

    // Validación de límites para invitado: máx 1000 líneas
    if (authStore.isGuest) {
      const lineCount = saveContent.split('\n').length;
      if (lineCount > 1000) {
        throw new Error(`Los invitados tienen un límite de 1000 líneas por archivo (actual: ${lineCount}).`);
      }
    }

    const data = await api.post('files', {
      path,
      content: saveContent,
      is_folder: false
    });

    // Actualizar archivo local en el store
    const existing = files.value.find(f => f.path === path);
    if (existing) {
      existing.content = saveContent;
      existing.updated_at = data.file?.updated_at || new Date().toISOString();
    } else {
      files.value.push({
        path,
        content: saveContent,
        is_folder: false,
        updated_at: data.file?.updated_at || new Date().toISOString()
      });
    }

    if (tab) {
      tab.isDirty = false;
    }

    if (authStore.isGuest) {
      guestStore.saveLocalFiles(files.value);
    }

    return data;
  }

  async function createFile(path, isFolder = false) {
    const data = await api.post('files', {
      path,
      content: '',
      is_folder: isFolder
    });
    await fetchFiles();
    if (!isFolder) {
      openFile(path);
    }
    return data;
  }

  async function deleteFile(path) {
    await api.delete('files', { path });
    // Si era una carpeta, también se cierran las pestañas de su interior.
    openTabs.value
      .filter(t => !t.shared && (t.path === path || t.path.startsWith(`${path}/`)))
      .forEach(t => closeTab(t.key));
    await fetchFiles();
  }

  // Tras renombrar o mover, las pestañas abiertas siguen al archivo. Si lo
  // movido es una carpeta, se actualizan también las pestañas de su interior.
  function retargetOpenTabs(oldPath, newPath) {
    const remap = (path) => {
      if (path === oldPath) return newPath;
      if (path.startsWith(`${oldPath}/`)) return newPath + path.slice(oldPath.length);
      return path;
    };
    for (const tab of openTabs.value) {
      if (tab.shared) continue;
      tab.path = remap(tab.path);
      tab.key = tab.path;
    }
    if (!activeIsShared.value) activeKey.value = remap(activeKey.value);
  }

  async function renameFile(oldPath, newPath) {
    // El backend expone el renombrado como PUT /api/files/rename.
    await api.put('files/rename', {
      old_path: oldPath,
      new_path: newPath
    });
    retargetOpenTabs(oldPath, newPath);
    await fetchFiles();
  }

  // Mover (drag & drop del árbol). targetFolder vacío = raíz. El backend
  // valida que el origen exista y que una carpeta no se mueva dentro de sí
  // misma; acá se descartan los movimientos que no cambian nada.
  async function moveItem(sourcePath, targetFolder = '') {
    const baseName = sourcePath.split('/').pop();
    const currentParent = sourcePath.split('/').slice(0, -1).join('/');
    if (targetFolder === currentParent) return false;
    if (targetFolder === sourcePath || targetFolder.startsWith(`${sourcePath}/`)) {
      throw new Error('No se puede mover una carpeta dentro de sí misma.');
    }
    const newPath = targetFolder ? `${targetFolder}/${baseName}` : baseName;
    if (files.value.some(f => f.path === newPath)) {
      throw new Error(`Ya existe "${newPath}" en el destino.`);
    }

    await api.put('files/move', {
      source_path: sourcePath,
      target_folder: targetFolder
    });
    retargetOpenTabs(sourcePath, newPath);
    await fetchFiles();
    return true;
  }

  async function saveAllDirtyTabs() {
    for (const tab of openTabs.value) {
      if (tab.isDirty && !tab.shared) {
        await saveFile(tab.path, tab.content);
      }
    }
  }

  // Descarga del proyecto completo en ZIP
  async function downloadZip() {
    const response = await fetch('/api/files/download', {
      credentials: 'include'
    });
    if (!response.ok) throw new Error('Error al generar ZIP del proyecto.');
    const blob = await response.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    const now = new Date();
    const ts = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
    a.href = url;
    a.download = `proyecto_c23_${ts}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  }

  // Restaura la carpeta templates/ sin tocar el resto de los archivos. Las
  // pestañas de plantillas se cierran porque su contenido cambia; si no queda
  // ninguna activa, se abre el saludo.
  async function restoreTemplates() {
    const data = await api.post('templates/reset', {});
    for (const tab of openTabs.value.filter(t => !t.shared && t.path.startsWith('templates/'))) {
      closeTab(tab.key);
    }
    files.value = data.files || [];
    if (authStore.isGuest) guestStore.saveLocalFiles(files.value);
    // Esperar a que el editor procese el cierre antes de reabrir la misma ruta.
    await nextTick();
    if (!activeKey.value && files.value.some(f => f.path === 'templates/saludo.c')) {
      openFile('templates/saludo.c');
    }
  }

  // Autoguardado periódico (cada 5s para invitados o según preferencia)
  function startAutoSaveTimer() {
    stopAutoSaveTimer();
    autoSaveInterval.value = setInterval(async () => {
      if (authStore.isGuest || prefs.autoSave) {
        try {
          await saveAllDirtyTabs();
        } catch (err) {
          console.warn('[files] Error en autoguardado:', err);
        }
      }
    }, 5000);
  }

  // Al reactivar el autoguardado se guardan de inmediato los cambios
  // pendientes (igual que el frontend anterior) en vez de esperar 5 s.
  watch(() => prefs.autoSave, (enabled) => {
    if (enabled) {
      saveAllDirtyTabs().catch((err) => {
        console.warn('[files] No se pudieron guardar los cambios pendientes:', err);
      });
    }
  });

  function stopAutoSaveTimer() {
    if (autoSaveInterval.value) {
      clearInterval(autoSaveInterval.value);
      autoSaveInterval.value = null;
    }
  }

  // Al cerrar sesión no deben quedar pestañas ni archivos del usuario anterior.
  function reset() {
    stopAutoSaveTimer();
    files.value = [];
    openTabs.value = [];
    activeKey.value = '';
  }

  // Al salir o al entrar con otra cuenta se descarta lo del usuario anterior,
  // aunque la vista del IDE no esté abierta (por ejemplo, si se sale desde el
  // inicio). Antes lo hacía solo la vista del IDE.
  watch(() => authStore.accountKey, (key, prev) => {
    if (prev && key !== prev) reset();
  });

  return {
    reset,
    files,
    openTabs,
    activeKey,
    activePath,
    activeTab,
    activeIsShared,
    activeFile,
    fileTree,
    isLoading,
    fetchFiles,
    openFile,
    openSharedFile,
    sharedKey,
    closeTab,
    updateTabContent,
    saveFile,
    createFile,
    deleteFile,
    renameFile,
    moveItem,
    saveAllDirtyTabs,
    downloadZip,
    restoreTemplates,
    startAutoSaveTimer,
    stopAutoSaveTimer
  };
});
