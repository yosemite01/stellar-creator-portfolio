import React, { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import { useTheme } from "../theme/ThemeProvider";
import { useI18n } from "../i18n/I18nProvider";
import { useOfflineData } from "../hooks/useOfflineData";
import type { CreatorSummary, HomeData, ProjectBountyItem } from "../types";
import { fetchHomeData } from "../services/homeData";
import { ROUTES } from "../constants/routes";
import { MetricCard } from "../components/dashboard/MetricCard";
import { CreatorCard } from "../components/home/CreatorCard";
import { ProjectBountyList } from "../components/home/ProjectBountyList";
import { ActionButton } from "../components/buttons/ActionButton";
import { FontSize, FontWeight, Radius, Spacing } from "../theme/tokens";
import { trigger } from "../haptics/HapticEngine";

export function HomeScreen() {
  const { colors, isDark } = useTheme();
  const { t } = useI18n();
  const router = useRouter();
  const { data, isLoading, error, isStale, cachedAt, refetch } =
    useOfflineData<HomeData>("home-screen-data", fetchHomeData, {
      ttlMs: 5 * 60 * 1000,
    });
  const [refreshing, setRefreshing] = useState(false);


  const handleNavigateToBiometric = useCallback(
    () => router.push(ROUTES.APP.BIOMETRIC),
    [router],
  );

  const handleNavigateToExplore = useCallback(() => router.push(ROUTES.APP.EXPLORE), [router]);
  const handleNavigateToBounties = useCallback(() => router.push(ROUTES.APP.BOUNTIES), [router]);
  const handleNavigateToCreators = useCallback(() => router.push(ROUTES.APP.CREATORS), [router]);
  const handleNavigateToPreferences = useCallback(() => router.push(ROUTES.APP.PREFERENCES), [router]);
  const handleNavigateToActivity = useCallback(() => router.push(ROUTES.APP.ACTIVITY), [router]);
  const handleNavigateToProfile = useCallback(() => router.push(ROUTES.APP.PROFILE), [router]);


  const handleRefresh = useCallback(async () => {
    void trigger("light");
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  const onCreatorPress = useCallback(
    (creator: CreatorSummary) => {
      void Haptics.selectionAsync();
      router.push({ pathname: ROUTES.APP.CREATOR, params: { id: creator.id } });
    },
    [router],
  );

  const onItemSelect = useCallback(
    (item: ProjectBountyItem) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      router.push({ pathname: ROUTES.APP.BOUNTY, params: { id: item.id } });
    },
    [router],
  );

  const featuredCreators = data?.featuredCreators ?? [];

  const trendingSection = useMemo(() => {
    if (featuredCreators.length === 0) return null;

    return (
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            {t("home.trendingTitle")}
          </Text>
          <Text
            style={[styles.sectionCaption, { color: colors.textSecondary }]}
          >
            {t("home.trendingCaption")}
          </Text>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.horizontalList}
        >
          {featuredCreators.map((item) => (
            <CreatorCard
              key={item.id}
              creator={item}
              onPress={() => onCreatorPress(item)}
            />
          ))}
        </ScrollView>
      </View>
    );
  }, [featuredCreators, colors.text, colors.textSecondary, onCreatorPress, t]);

  const metricsSection = useMemo(() => {
    if (!data) return null;
    return (
      <View style={styles.metricsGrid}>
        {data.quickMetrics.map((metric) => (
          <MetricCard
            key={metric.id}
            metric={metric}
            style={styles.metricCell}
          />
        ))}
      </View>
    );
  }, [data]);

  return (
    <SafeAreaView
      testID="home-screen"
      style={[styles.safe, { backgroundColor: colors.background }]}
    >
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={handleRefresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
        showsVerticalScrollIndicator={false}
      >
        <View
          style={[
            styles.hero,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View>
            <Text style={[styles.title, { color: colors.text }]}>
              {t("home.greeting")}
            </Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {t("home.subtitle")}
            </Text>
          </View>
          <View style={styles.heroActions}>
            <ActionButton
              title={t("home.useBiometrics")}
              onPress={handleNavigateToBiometric}
              variant="primary"
              accessibilityLabel="Open biometric authentication screen"
            />
            <ActionButton
              title={t("home.refresh")}
              onPress={handleRefresh}
              variant="secondary"
              accessibilityLabel="Refresh home content"
            />
          </View>
          <View style={styles.featureActions}>
          </View>
          <View style={styles.featureActions}>
            <ActionButton
              title={t("home.explore")}
              onPress={handleNavigateToExplore}
              variant="secondary"
              style={styles.featureButton}
              accessibilityLabel="Search bounties and creators"
            />
            <ActionButton
              title={t("home.bounties")}
              onPress={handleNavigateToBounties}
              variant="secondary"
              style={styles.featureButton}
              accessibilityLabel="Open the bounty list"
            />
            <ActionButton
              title={t("home.creators")}
              onPress={handleNavigateToCreators}
              variant="secondary"
              style={styles.featureButton}
              accessibilityLabel="Open the creator directory"
            />
            <ActionButton
              title={t("home.preferences")}
              onPress={handleNavigateToPreferences}
              variant="secondary"
              style={styles.featureButton}
              accessibilityLabel="Open preferences"
            />
          </View>
          <View style={styles.featureActions}>
            <ActionButton
              title={t("home.activity")}
              onPress={handleNavigateToActivity}
              variant="secondary"
              style={styles.featureButton}
              accessibilityLabel="Open the activity timeline"
            />
            <ActionButton
              title={t("home.profile")}
              onPress={handleNavigateToProfile}
              variant="secondary"
              style={styles.featureButton}
              accessibilityLabel="Open your profile"
            />
          </View>
        </View>

        {isStale && cachedAt && (
          <View
            style={[
              styles.staleBadge,
              {
                backgroundColor: colors.warningLight,
                borderColor: colors.warning,
              },
            ]}
          >
            <Text style={[styles.staleText, { color: colors.warning }]}>
              {t("home.cachedData", { time: cachedAt.toLocaleTimeString() })}
            </Text>
          </View>
        )}

        {isLoading && !data ? (
          <View style={styles.loadingWrapper}>
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
              {t("home.loadingAnalytics")}
            </Text>
          </View>
        ) : error && !data ? (
          <View style={styles.loadingWrapper} accessibilityRole="alert">
            <Text style={[styles.loadingText, { color: colors.error }]}>
              {t("home.loadError")}
            </Text>
            <ActionButton
              title={t("home.retry")}
              onPress={handleRefresh}
              variant="secondary"
              accessibilityLabel="Retry loading home"
            />
          </View>
        ) : data &&
          data.projectBountyItems.length === 0 &&
          data.featuredCreators.length === 0 ? (
          <View style={styles.loadingWrapper}>
            <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
              {t("home.empty")}
            </Text>
          </View>
        ) : (
          <>
            {metricsSection}
            {trendingSection}
            {data && data.projectBountyItems.length > 0 && (
              <ProjectBountyList
                items={data.projectBountyItems}
                title={t("home.projectBountyFeed")}
                onSelect={onItemSelect}
              />
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: {
    padding: Spacing.base,
    paddingBottom: Spacing["3xl"],
  },
  hero: {
    borderRadius: Radius.xl,
    borderWidth: 1,
    padding: Spacing.base,
    marginBottom: Spacing.lg,
  },
  title: {
    fontSize: FontSize["3xl"],
    fontWeight: FontWeight.extrabold,
    marginBottom: Spacing.sm,
  },
  subtitle: {
    fontSize: FontSize.base,
    lineHeight: 22,
  },
  heroActions: {
    marginTop: Spacing.lg,
    flexDirection: "row",
    justifyContent: "space-between",
  },
  featureActions: {
    marginTop: Spacing.sm,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
  },
  featureButton: {
    flex: 1,
    minWidth: 100,
    marginRight: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  staleBadge: {
    borderRadius: Radius.lg,
    borderWidth: 1,
    padding: Spacing.sm,
    marginBottom: Spacing.lg,
  },
  staleText: {
    fontSize: FontSize.xs,
    textAlign: "center",
  },
  loadingWrapper: {
    padding: Spacing.xl,
    alignItems: "center",
  },
  loadingText: {
    marginTop: Spacing.sm,
    fontSize: FontSize.sm,
  },
  section: {
    marginBottom: Spacing.lg,
  },
  sectionHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.bold,
  },
  sectionCaption: {
    fontSize: FontSize.xs,
  },
  horizontalList: {
    paddingVertical: Spacing.sm,
  },
  metricsGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    marginBottom: Spacing.lg,
  },
  metricCell: {
    width: "48%",
    marginBottom: Spacing.sm,
  },
});
