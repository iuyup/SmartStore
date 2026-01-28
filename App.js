import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  FlatList,
  Image,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import AsyncStorage from "@react-native-async-storage/async-storage";

/**
 * 简易仓储管理 App（单文件版）
 * - 顶部：拍照/选图 + 商品名称 + 入库
 * - 底部：库存列表 + 数量加减（减到 0 弹窗确认删除）
 *
 * 兼容性说明：
 * - iOS/Android：优先使用相机拍照（会请求相机权限）
 * - Web：不走相机（浏览器相机权限/实现差异大），改为“选择文件”即可
 */

// 小型内联“相机图标”（不依赖额外库，避免你还要装 icon 包）
function CameraPlaceholder() {
  return (
    <View style={styles.cameraPlaceholder}>
      <View style={styles.cameraBody} />
      <View style={styles.cameraLens} />
      <View style={styles.cameraTop} />
    </View>
  );
}

export default function App() {
  // 入库输入区：图片与名称
  const [draftName, setDraftName] = useState("");
  const [draftUri, setDraftUri] = useState(null); // string | null

  // 库存列表数据
  const [items, setItems] = useState(() => [
    {
      id: "seed-1",
      name: "可乐",
      qty: 12,
      uri: null,
    },
    {
      id: "seed-2",
      name: "矿泉水",
      qty: 30,
      uri: null,
    },
  ]);

  // 当前是否已经完成了从本地存储的首次加载
  const [hydrated, setHydrated] = useState(false);

  // 数量输入框临时编辑值（字符串），key 为 item.id
  const [editingQtyMap, setEditingQtyMap] = useState({});

  const totalKinds = items.length;
  const totalQty = useMemo(
    () => items.reduce((sum, it) => sum + (it.qty || 0), 0),
    [items]
  );

  // --- 持久化：启动时读取、变更时保存 ---

  // 启动时，从 AsyncStorage 读取本地数据
  useEffect(() => {
    let cancelled = false;

    const KEY = "warehouse_data";
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (!raw) {
          if (!cancelled) setHydrated(true);
          return;
        }
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) {
          if (!cancelled) setHydrated(true);
          return;
        }
        if (!cancelled) {
          setItems(parsed);
          setHydrated(true);
        }
      } catch (e) {
        // 读取/解析失败时，忽略并使用默认数据
        if (!cancelled) setHydrated(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // 当 items 变化时，同步保存到 AsyncStorage
  useEffect(() => {
    if (!hydrated) return; // 避免在尚未读取完成时就覆盖本地数据
    const KEY = "warehouse_data";
    AsyncStorage.setItem(KEY, JSON.stringify(items)).catch(() => {
      // 如写入失败，这里可以上报日志；简单 demo 中忽略
    });
  }, [items, hydrated]);

  // 选择/拍摄图片：Web 用相册，手机端优先相机
  const pickOrTakePhoto = async () => {
    try {
      // Web 环境：直接选择文件（相册）
      if (Platform.OS === "web") {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          quality: 0.8,
        });
        if (!result.canceled && result.assets?.[0]?.uri) {
          setDraftUri(result.assets[0].uri);
        }
        return;
      }

      // iOS/Android：优先相机
      const camPerm = await ImagePicker.requestCameraPermissionsAsync();
      if (!camPerm.granted) {
        Alert.alert("需要相机权限", "请允许相机权限后再拍照。");
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        quality: 0.8,
      });

      if (!result.canceled && result.assets?.[0]?.uri) {
        setDraftUri(result.assets[0].uri);
      }
    } catch (e) {
      Alert.alert("选择图片失败", "请稍后重试。");
    }
  };

  // 入库：把（图片、名称、默认数量1）加入列表，并清空输入
  const onStockIn = () => {
    const name = draftName.trim();
    if (!name) {
      Alert.alert("提示", "请先输入商品名称。");
      return;
    }

    const newItem = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      name,
      qty: 1,
      uri: draftUri,
    };

    // 规则：这里“直接新增一条记录”。如果你更希望“同名累加”，也可以后续改成 merge 逻辑。
    setItems((prev) => [newItem, ...prev]);

    // 清空输入
    setDraftName("");
    setDraftUri(null);
  };

  const incQty = (id) => {
    setItems((prev) =>
      prev.map((it) => (it.id === id ? { ...it, qty: it.qty + 1 } : it))
    );
  };

  const decQty = (id) => {
    setItems((prev) => {
      const target = prev.find((it) => it.id === id);
      if (!target) return prev;

      // 如果减到 0：弹窗确认是否删除该商品
      if (target.qty <= 1) {
        Alert.alert("删除商品？", `“${target.name}”库存将为 0，是否删除？`, [
          { text: "取消", style: "cancel" },
          {
            text: "删除",
            style: "destructive",
            onPress: () =>
              setItems((pp) => pp.filter((it) => it.id !== id)),
          },
        ]);
        return prev; // 这里不直接改动，等待弹窗回调处理
      }

      return prev.map((it) => (it.id === id ? { ...it, qty: it.qty - 1 } : it));
    });
  };

  // 文本输入过程中，更新本地编辑态
  const handleQtyChangeText = (id, text) => {
    // 只保留数字，避免出现多种非法字符
    const cleaned = text.replace(/[^\d]/g, "");
    setEditingQtyMap((prev) => ({
      ...prev,
      [id]: cleaned,
    }));
  };

  // 编辑结束时，提交数量变更
  const commitQtyEdit = (id) => {
    setItems((prev) => {
      const current = prev.find((it) => it.id === id);
      if (!current) return prev;

      const raw = editingQtyMap[id];
      // 如果为空或全是非法字符，则保持原值不变
      if (raw == null || raw === "") {
        return prev;
      }

      const next = Number(raw);
      // 非数字或 NaN：保持原值
      if (!Number.isFinite(next)) {
        return prev;
      }

      // 允许设置为 0（代表有记录但无库存，不自动删除）
      const safe = next < 0 ? 0 : Math.floor(next);

      return prev.map((it) =>
        it.id === id
          ? {
              ...it,
              qty: safe,
            }
          : it
      );
    });

    // 提交后清理临时编辑值，让 TextInput 回到以状态为准
    setEditingQtyMap((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  };

  const renderItem = ({ item }) => {
    const displayQty =
      editingQtyMap[item.id] != null
        ? editingQtyMap[item.id]
        : String(item.qty ?? 0);

    return (
      <View style={styles.stockCard}>
        {/* 左：图片（圆角） */}
        <View style={styles.thumbWrap}>
          {item.uri ? (
            <Image source={{ uri: item.uri }} style={styles.thumb} />
          ) : (
            <View style={styles.thumbEmpty}>
              <Text style={styles.thumbEmptyText}>无图</Text>
            </View>
          )}
        </View>

        {/* 中：名称（占据剩余空间，可换行） */}
        <View style={styles.stockMid}>
          <Text style={styles.stockName} numberOfLines={2}>
            {item.name}
          </Text>
        </View>

        {/* 右：数量控制区（胶囊容器包裹 - 输入框 +） */}
        <View style={styles.qtyArea}>
          <View style={styles.qtyPill}>
            <Pressable
              onPress={() => decQty(item.id)}
              style={({ pressed }) => [
                styles.qtyBtn,
                styles.qtyBtnMinus,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.qtyBtnText}>-</Text>
            </Pressable>

            <View style={styles.qtyValueWrap}>
              <TextInput
                value={displayQty}
                onChangeText={(text) => handleQtyChangeText(item.id, text)}
                keyboardType="numeric"
                style={styles.qtyInput}
                textAlign="center"
                onEndEditing={() => commitQtyEdit(item.id)}
                onBlur={() => commitQtyEdit(item.id)}
              />
            </View>

            <Pressable
              onPress={() => incQty(item.id)}
              style={({ pressed }) => [
                styles.qtyBtn,
                styles.qtyBtnPlus,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.qtyBtnText}>+</Text>
            </Pressable>
          </View>
        </View>
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="dark-content" backgroundColor={styles.root.backgroundColor} />

      {/* 顶部标题 */}
      <View style={styles.header}>
        <Text style={styles.title}>简易仓储管理</Text>
        <Text style={styles.subTitle}>
          商品种类：{totalKinds} · 总库存：{totalQty}
        </Text>
      </View>

      {/* 顶部输入区（进货） */}
      <View style={styles.inPanel}>
        {/* 左：方形拍照按钮 */}
        <Pressable
          onPress={pickOrTakePhoto}
          style={({ pressed }) => [
            styles.photoBtn,
            pressed && styles.pressed,
          ]}
        >
          {draftUri ? (
            <Image source={{ uri: draftUri }} style={styles.photoPreview} />
          ) : (
            <CameraPlaceholder />
          )}
          <Text style={styles.photoHint}>
            {Platform.OS === "web" ? "选图" : "拍照"}
          </Text>
        </Pressable>

        {/* 中：商品名称输入框 */}
        <View style={styles.nameWrap}>
          <Text style={styles.label}>商品名称</Text>
          <TextInput
            value={draftName}
            onChangeText={setDraftName}
            placeholder="请输入商品名称，如：可乐"
            placeholderTextColor="#9AA2AF"
            style={styles.nameInput}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
          />
        </View>

        {/* 右：大入库按钮 */}
        <Pressable
          onPress={onStockIn}
          style={({ pressed }) => [
            styles.inBtn,
            pressed && styles.pressedDark,
          ]}
        >
          <Text style={styles.inBtnText}>入库</Text>
        </Pressable>
      </View>

      {/* 底部列表区（库存） */}
      <View style={styles.listArea}>
        <View style={styles.listHeader}>
          <Text style={styles.listTitle}>库存</Text>
          <Text style={styles.listMeta}>点击 + / - 快速调整</Text>
        </View>

        <FlatList
          data={items}
          keyExtractor={(it) => it.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.sep} />}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Text style={styles.emptyTitle}>暂无库存</Text>
              <Text style={styles.emptySub}>
                在上方输入商品名称并点击“入库”即可添加。
              </Text>
            </View>
          }
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#F6F7F9",
  },

  header: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
  },
  title: {
    fontSize: 22,
    fontWeight: "800",
    color: "#111827",
  },
  subTitle: {
    marginTop: 6,
    color: "#6B7280",
    fontSize: 13,
  },

  // 顶部输入区（进货）
  inPanel: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },

  // 左侧拍照按钮（方形、大、可预览）
  photoBtn: {
    width: 86,
    height: 86,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  photoPreview: {
    width: "100%",
    height: "100%",
  },
  photoHint: {
    position: "absolute",
    bottom: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(17,24,39,0.72)",
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },

  // 中间商品名称输入
  nameWrap: {
    flex: 1,
  },
  label: {
    color: "#374151",
    fontWeight: "700",
    marginBottom: 8,
  },
  nameInput: {
    height: 54,
    borderRadius: 14,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E5E7EB",
    paddingHorizontal: 14,
    fontSize: 16,
    color: "#111827",
  },

  // 右侧大入库按钮
  inBtn: {
    width: 92,
    height: 86,
    borderRadius: 16,
    backgroundColor: "#111827",
    alignItems: "center",
    justifyContent: "center",
  },
  inBtnText: {
    color: "#FFFFFF",
    fontSize: 18,
    fontWeight: "900",
    letterSpacing: 1,
  },

  // 列表区
  listArea: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  listHeader: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    paddingVertical: 10,
  },
  listTitle: {
    fontSize: 16,
    fontWeight: "900",
    color: "#111827",
  },
  listMeta: {
    color: "#6B7280",
    fontSize: 12,
  },
  listContent: {
    paddingBottom: 16,
  },
  sep: { height: 10 },

  // 库存卡片
  stockCard: {
    flexDirection: "row",
    alignItems: "center",
    padding: 12,
    borderRadius: 16,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#EEF0F3",
  },
  thumbWrap: {
    width: 64,
    height: 64,
    borderRadius: 14,
    overflow: "hidden",
    backgroundColor: "#F3F4F6",
    marginRight: 10,
  },
  thumb: { width: "100%", height: "100%" },
  thumbEmpty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  thumbEmptyText: { color: "#9CA3AF", fontWeight: "700" },

  stockMid: {
    flex: 1,
    minHeight: 64,
    justifyContent: "center",
    marginRight: 10,
  },
  stockName: {
    fontSize: 18,
    fontWeight: "900",
    color: "#111827",
  },

  // 数量控制区：红[-] | 数量(可编辑) | 绿[+]
  qtyArea: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  // 胶囊容器，包裹 [-] [输入框] [+]
  qtyPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F5F5F5",
    borderRadius: 20,
    padding: 4,
  },
  qtyBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  qtyBtnMinus: {
    backgroundColor: "#EF4444",
  },
  qtyBtnPlus: {
    backgroundColor: "#22C55E",
  },
  qtyBtnText: {
    color: "#FFFFFF",
    fontSize: 26,
    fontWeight: "900",
    lineHeight: 28,
  },
  qtyValueWrap: {
    width: 60,
    marginHorizontal: 6,
  },
  // 中间数量输入框样式：纯白底、浅边框、文字居中、固定宽度
  qtyInput: {
    width: "100%",
    height: 30,
    borderRadius: 4,
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#E0E0E0",
    paddingHorizontal: 4,
    fontSize: 16,
    fontWeight: "700",
    color: "#111827",
  },

  // 空列表
  empty: {
    paddingVertical: 24,
    alignItems: "center",
  },
  emptyTitle: { fontSize: 14, fontWeight: "900", color: "#111827" },
  emptySub: { marginTop: 8, color: "#6B7280", textAlign: "center" },

  // 轻微按压反馈
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.99 }],
  },
  pressedDark: {
    opacity: 0.9,
    transform: [{ scale: 0.99 }],
  },

  // 内联相机占位图标样式
  cameraPlaceholder: {
    width: 36,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  cameraBody: {
    position: "absolute",
    width: 34,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#111827",
    backgroundColor: "#FFFFFF",
  },
  cameraLens: {
    position: "absolute",
    width: 12,
    height: 12,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: "#111827",
    backgroundColor: "#E5E7EB",
  },
  cameraTop: {
    position: "absolute",
    top: -4,
    left: 6,
    width: 12,
    height: 8,
    borderRadius: 4,
    borderWidth: 2,
    borderColor: "#111827",
    backgroundColor: "#FFFFFF",
  },
});

