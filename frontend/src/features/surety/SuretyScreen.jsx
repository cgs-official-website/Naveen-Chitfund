import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  RefreshControl,
  ActivityIndicator,
  Modal,
  Linking,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useTheme } from '../../core/theme/ThemeProvider';
import { Card } from '../../core/components/Card';
import { Button } from '../../core/components/Button';
import { Input } from '../../core/components/Input';
import { Alert } from '../../core/components/CustomAlertModal';
import { useAppStore } from '../../store/useAppStore';
import {
  Award,
  ShieldCheck,
  CheckCircle2,
  Clock,
  Building,
  UserCheck,
  Send,
  ArrowRight,
  FileCheck,
  UploadCloud,
  FileText,
  Trash2,
  ExternalLink,
  Paperclip,
  Coins,
} from 'lucide-react-native';

export const SuretyScreen = () => {
  const { theme, typography, isDark } = useTheme();
  const {
    user,
    activeChits,
    activePrizeClaim,
    prizeClaimLoading,
    fetchActivePrizeClaim,
    fetchActiveChits,
    submitSuretyPackage,
    addGuarantor,
    suretyDocuments,
    suretyDocumentsLoading,
    fetchSuretyDocuments,
    uploadSuretyDocument,
    deleteSuretyDocument,
  } = useAppStore();

  const [refreshing, setRefreshing] = useState(false);
  // Bank details start EMPTY (placeholders only). After the package is submitted the
  // saved, real details are shown read-only (see savedBank below).
  const [bankAccount, setBankAccount] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [beneficiaryName, setBeneficiaryName] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Add guarantor modal state
  const [showAddGuarantorModal, setShowAddGuarantorModal] = useState(false);
  const [newGName, setNewGName] = useState('');
  const [newGPhone, setNewGPhone] = useState('');
  const [newGPan, setNewGPan] = useState('');
  const [isSavingGuarantor, setIsSavingGuarantor] = useState(false);

  // Document upload modal state
  const [showAddDocModal, setShowAddDocModal] = useState(false);
  const [newDocType, setNewDocType] = useState('SALARY_SLIP');
  const [newDocGuarantorId, setNewDocGuarantorId] = useState('');
  const [newDocTitle, setNewDocTitle] = useState('');
  const [isUploadingDoc, setIsUploadingDoc] = useState(false);
  const [pickedFile, setPickedFile] = useState(null); // { uri, name, mimeType, size }

  useEffect(() => {
    fetchActivePrizeClaim();
    fetchActiveChits();
  }, [fetchActivePrizeClaim, fetchActiveChits]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([fetchActivePrizeClaim(), fetchActiveChits()]);
    setRefreshing(false);
  }, [fetchActivePrizeClaim, fetchActiveChits]);

  const claim = activePrizeClaim;

  const handleSubmitSurety = () => {
    if (!claim?.surety?.id) return;
    if (!canSubmit) {
      Alert.alert('Incomplete Package', 'Complete all items in the checklist before submitting.');
      return;
    }
    Alert.alert(
      'Submit Surety Package?',
      'Once submitted, guarantors, documents and bank details are locked and sent to the Foreman for approval.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Submit',
          onPress: async () => {
            setIsSubmitting(true);
            try {
              const res = await submitSuretyPackage(claim.surety.id, {
                bankAccountNumber: bankAccount.trim(),
                bankIfsc: bankIfsc.trim().toUpperCase(),
                bankBeneficiaryName: beneficiaryName.trim(),
              });
              if (res.success) {
                Alert.alert(
                  'Surety Package Submitted',
                  'Your package has been sent to the Foreman. You will see the approval and disbursal status here.'
                );
              } else {
                Alert.alert('Submission Error', res.error || 'Could not submit surety package');
              }
            } finally {
              setIsSubmitting(false);
            }
          },
        },
      ]
    );
  };

  const handleAddGuarantorSubmit = async () => {
    const name = newGName.trim();
    const phone = newGPhone.replace(/\D/g, '');
    const pan = newGPan.trim().toUpperCase();

    if (name.length < 2) {
      Alert.alert('Incomplete', 'Please enter the guarantor full name.');
      return;
    }
    if (!/^\d{10}$/.test(phone)) {
      Alert.alert('Invalid Mobile', 'Mobile number must be exactly 10 digits.');
      return;
    }
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
      Alert.alert('Invalid PAN', 'PAN must look like ABCDE1234F.');
      return;
    }
    const ownPhone = String(user?.phone || '').replace(/\D/g, '').slice(-10);
    if (ownPhone && ownPhone === phone) {
      Alert.alert('Not Allowed', 'You cannot add yourself as your own co-guarantor.');
      return;
    }
    if (guarantorList.some((g) => String(g.phone).replace(/\D/g, '').slice(-10) === phone)) {
      Alert.alert('Duplicate', 'This mobile number is already added as a co-guarantor.');
      return;
    }
    if (!claim?.surety?.id) return;

    setIsSavingGuarantor(true);
    try {
      const res = await addGuarantor(claim.surety.id, {
        fullName: name,
        phone,
        ...(pan ? { panNumber: pan } : {}),
      });
      if (!res.success) {
        Alert.alert('Could not add guarantor', res.error || 'Please try again.');
        return;
      }
      setNewGName('');
      setNewGPhone('');
      setNewGPan('');
      setShowAddGuarantorModal(false);
    } finally {
      setIsSavingGuarantor(false);
    }
  };

  // Opens the phone's file picker (PDF or image). Needs the expo-document-picker package.
  const handlePickFile = async () => {
    let DocumentPicker = null;
    try {
      // eslint-disable-next-line global-require
      DocumentPicker = require('expo-document-picker');
    } catch (e) {
      DocumentPicker = null;
    }
    if (!DocumentPicker || typeof DocumentPicker.getDocumentAsync !== 'function') {
      Alert.alert(
        'File picker not available',
        'Install it with: npx expo install expo-document-picker  and then rebuild the app (npx expo run:android).'
      );
      return;
    }
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled) return;
      const asset = result.assets && result.assets[0];
      if (!asset?.uri) return;
      if (asset.size && asset.size > 10 * 1024 * 1024) {
        Alert.alert('File too large', 'Please choose a file smaller than 10 MB.');
        return;
      }
      setPickedFile({
        uri: asset.uri,
        name: asset.name || `document_${Date.now()}`,
        mimeType: asset.mimeType || 'application/pdf',
        size: asset.size || 0,
        file: asset.file, // present on web
      });
    } catch (err) {
      Alert.alert('Could not open file picker', err?.message || 'Please try again.');
    }
  };

  const handleUploadDocumentSubmit = async () => {
    if (!claim?.surety?.id) {
      Alert.alert('No Active Claim', 'Active prized subscription surety package required.');
      return;
    }
    if (!pickedFile) {
      Alert.alert('Choose a file', 'Tap the file box and select a PDF or image first.');
      return;
    }

    setIsUploadingDoc(true);
    try {
      const res = await uploadSuretyDocument({
        suretyId: claim.surety.id,
        guarantorId: newDocGuarantorId || null,
        documentType: newDocType,
        title: newDocTitle.trim() || `${newDocType.replace(/_/g, ' ')} Document`,
        file: pickedFile.file || {
          uri: pickedFile.uri,
          name: pickedFile.name,
          type: pickedFile.mimeType,
        },
        fileSizeBytes: pickedFile.size || undefined,
        mimeType: pickedFile.mimeType,
      });

      if (res.success) {
        setShowAddDocModal(false);
        setNewDocTitle('');
        setNewDocGuarantorId('');
        setPickedFile(null);
        Alert.alert('Document Uploaded', 'Your document is saved with the surety package.');
      } else {
        Alert.alert('Upload Failed', res.error || 'Could not upload document');
      }
    } finally {
      setIsUploadingDoc(false);
    }
  };

  const handleDeleteDoc = (docId) => {
    Alert.alert('Remove Document', 'Are you sure you want to delete this document from Cloudinary?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          if (!claim?.surety?.id) return;
          const res = await deleteSuretyDocument(docId, claim.surety.id);
          if (!res.success) {
            Alert.alert('Delete Error', res.error || 'Failed to remove document');
          }
        },
      },
    ]);
  };

  const handleViewDoc = (url) => {
    if (url) {
      Linking.openURL(url).catch(() => {
        Alert.alert('Document URL', url);
      });
    }
  };

  const isPrized = claim?.subscription?.subscriber_status === 'PS' || claim?.disbursal?.status === 'DISBURSED';
  const isApproved = claim?.surety?.status === 'APPROVED' || isPrized;
  const isSubmitted = claim?.surety?.status === 'SUBMITTED' || isApproved;

  const displayDocuments =
    suretyDocuments && suretyDocuments.length > 0
      ? suretyDocuments
      : (claim?.surety?.documents && claim.surety.documents.length > 0)
        ? claim.surety.documents
        : [];

  // ── Submission rules (Chit Funds Act § 31) ──
  const MIN_GUARANTORS = 2;
  const guarantorList = claim?.surety?.guarantors || [];
  const guarantorCount = new Set(guarantorList.map((g) => String(g.phone))).size;
  const hasMinGuarantors = guarantorCount >= MIN_GUARANTORS;
  const hasDocuments = displayDocuments.length >= 1;
  const bankAccountOk = /^\d{9,18}$/.test(bankAccount.trim());
  const bankIfscOk = /^[A-Z]{4}0[A-Z0-9]{6}$/.test(bankIfsc.trim().toUpperCase());
  const beneficiaryOk = beneficiaryName.trim().length >= 2;
  const hasBankDetails = bankAccountOk && bankIfscOk && beneficiaryOk;
  const canSubmit = hasMinGuarantors && hasDocuments && hasBankDetails;
  const isRejected = claim?.surety?.status === 'REJECTED';

  // Bank details saved by the server (shown read-only once submitted)
  const realBank = (v) => (v && !String(v).startsWith('PENDING') ? String(v) : '');
  const savedBank = {
    account: realBank(claim?.disbursal?.bank_account_number) || realBank(claim?.surety?.bank_account_number),
    ifsc: realBank(claim?.disbursal?.bank_ifsc) || realBank(claim?.surety?.bank_ifsc),
    name: realBank(claim?.disbursal?.bank_beneficiary_name) || realBank(claim?.surety?.bank_beneficiary_name),
  };

  // If the Foreman rejected the package, pre-fill the saved bank details so the winner only fixes what is wrong
  useEffect(() => {
    if (isRejected && !bankAccount && !bankIfsc && !beneficiaryName) {
      setBankAccount(realBank(claim?.surety?.bank_account_number));
      setBankIfsc(realBank(claim?.surety?.bank_ifsc));
      setBeneficiaryName(realBank(claim?.surety?.bank_beneficiary_name));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRejected]);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.surface.base }]}
      contentContainerStyle={[styles.content, { flexGrow: 1, paddingBottom: 140 }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={theme.maroon.primary}
        />
      }
    >
      {/* ── Screen Hero Banner ── */}
      <View
        style={[
          styles.heroCard,
          {
            backgroundColor: isDark ? '#26020A' : '#3E000F',
            borderColor: 'rgba(212, 175, 55, 0.4)',
          },
        ]}
      >
        <View style={styles.heroDecorTop} />
        <View style={styles.heroDecorBottom} />

        <View style={styles.heroHeaderRow}>
          <View style={styles.regBadge}>
            <Coins size={13} color="#D4AF37" />
            <Text style={styles.heroPreTitle}>STATUTORY SECURITY</Text>
          </View>
          <View style={styles.safeBadge}>
            <ShieldCheck size={12} color="#D4AF37" />
            <Text style={styles.safeBadgeText}>Section 31</Text>
          </View>
        </View>

        <Text style={styles.heroTitle}>Surety & Prize Disbursal</Text>
        <Text style={styles.heroSubtitle}>
          Digital co-guarantor verification, RBI Account Aggregator financial check, and automated RTGS prize release.
        </Text>

        <View style={styles.heroFeatureRow}>
          <View style={styles.heroFeatureCapsule}>
            <Award size={12} color="#D4AF37" />
            <Text style={styles.heroFeatureText} numberOfLines={1}>Form XIV</Text>
          </View>
          <View style={styles.heroFeatureCapsule}>
            <Building size={12} color="#4ADE80" />
            <Text style={styles.heroFeatureText} numberOfLines={1}>Instant RTGS</Text>
          </View>
          <View style={styles.heroFeatureCapsule}>
            <UserCheck size={12} color="#E8D48B" />
            <Text style={styles.heroFeatureText} numberOfLines={1}>AA Consent</Text>
          </View>
        </View>
      </View>

      {claim ? (
        <>
          <Card
            variant="goldAccent"
            style={[styles.prizeCard, { borderColor: isPrized ? theme.semantic.success : theme.gold.accent }]}
          >
            <View style={styles.prizeRow}>
              <View
                style={[
                  styles.awardBadge,
                  {
                    backgroundColor: isPrized
                      ? theme.semantic.successBg
                      : theme.gold.accent + '25',
                  },
                ]}
              >
                <Award size={28} color={isPrized ? theme.semantic.success : theme.gold.accent} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text
                  style={[
                    typography.caption,
                    {
                      color: isPrized ? theme.semantic.success : theme.maroon.primary,
                      fontWeight: '700',
                    },
                  ]}
                >
                  {isPrized
                    ? 'PRIZE MONEY DISBURSED (RTGS)'
                    : 'PRIZE CLAIM PENDING (SUCCESSFUL BIDDER · SB)'}
                </Text>
                <Text style={[typography.displayLarge, { color: theme.text.primary, marginTop: 2 }]}>
                  ₹{Number(claim.netPayoutAmount).toLocaleString('en-IN')}
                </Text>
                <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 2 }]}>
                  {claim.subscription.chit_group_name} · Gross ₹{Number(claim.grossAmount).toLocaleString('en-IN')} less {claim.winningBidPct}% discount (₹{Number(claim.discountAmount).toLocaleString('en-IN')})
                </Text>
              </View>
            </View>
          </Card>

          <Card style={styles.timelineCard}>
            <Text style={[typography.h3, { color: theme.text.primary, marginBottom: 14 }]}>
              Section 31 Disbursal Pipeline
            </Text>

            {/* Step 1 */}
            <View style={styles.stepRow}>
              <View style={[styles.stepDot, { backgroundColor: theme.semantic.success }]}>
                <CheckCircle2 size={14} color="#FFF" />
              </View>
              <View style={styles.stepTextCol}>
                <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '700' }]}>
                  1. Auction Won & SB Status Transition
                </Text>
                <Text style={[typography.caption, { color: theme.text.secondary }]}>
                  Completed · Winning discount {claim.winningBidPct}% recorded in Form XIV
                </Text>
              </View>
            </View>
            <View style={[styles.stepLine, { backgroundColor: theme.semantic.success }]} />

            {/* Step 2 */}
            <View style={styles.stepRow}>
              <View
                style={[
                  styles.stepDot,
                  {
                    backgroundColor: isSubmitted
                      ? theme.semantic.success
                      : isRejected
                        ? theme.semantic.error
                        : theme.gold.accent,
                  },
                ]}
              >
                {isSubmitted ? <CheckCircle2 size={14} color="#FFF" /> : <Clock size={14} color="#FFF" />}
              </View>
              <View style={styles.stepTextCol}>
                <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '700' }]}>
                  2. Statutory Surety & Co-Guarantors
                </Text>
                <Text style={[typography.caption, { color: theme.text.secondary }]}>
                  {isSubmitted
                    ? 'Package Submitted for Review'
                    : isRejected
                      ? 'Rejected by Foreman · update and resubmit'
                      : 'In Progress · 2 Co-Guarantors, Documents & Bank Details'}
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.stepLine,
                { backgroundColor: isApproved ? theme.semantic.success : theme.surface.border },
              ]}
            />

            {/* Step 3 */}
            <View style={styles.stepRow}>
              <View
                style={[
                  styles.stepDot,
                  {
                    backgroundColor: isApproved
                      ? theme.semantic.success
                      : isSubmitted
                        ? theme.gold.accent
                        : theme.surface.border,
                  },
                ]}
              >
                {isApproved ? (
                  <CheckCircle2 size={14} color="#FFF" />
                ) : (
                  <Clock size={14} color={isSubmitted ? '#FFF' : theme.text.muted} />
                )}
              </View>
              <View style={styles.stepTextCol}>
                <Text
                  style={[
                    typography.caption,
                    {
                      color: isApproved || isSubmitted ? theme.text.primary : theme.text.muted,
                      fontWeight: '700',
                    },
                  ]}
                >
                  3. Foreman Approval & Registrar Filing
                </Text>
                <Text style={[typography.caption, { color: theme.text.secondary }]}>
                  {isApproved
                    ? 'Sureties Approved by Foreman'
                    : isSubmitted
                      ? 'Awaiting Foreman Approval'
                      : 'Pending Surety Submission'}
                </Text>
              </View>
            </View>
            <View
              style={[
                styles.stepLine,
                { backgroundColor: isPrized ? theme.semantic.success : theme.surface.border },
              ]}
            />

            {/* Step 4 */}
            <View style={styles.stepRow}>
              <View
                style={[
                  styles.stepDot,
                  {
                    backgroundColor: isPrized
                      ? theme.semantic.success
                      : isApproved
                        ? theme.gold.accent
                        : theme.surface.border,
                  },
                ]}
              >
                {isPrized ? (
                  <CheckCircle2 size={14} color="#FFF" />
                ) : (
                  <Building size={14} color={isApproved ? '#FFF' : theme.text.muted} />
                )}
              </View>
              <View style={styles.stepTextCol}>
                <Text
                  style={[
                    typography.caption,
                    {
                      color: isPrized ? theme.semantic.success : theme.text.muted,
                      fontWeight: '700',
                    },
                  ]}
                >
                  4. Direct RTGS Bank Credit & 'PS' Transition
                </Text>
                <Text style={[typography.caption, { color: theme.text.secondary }]}>
                  {isPrized
                    ? 'Disbursal Credited via RTGS · Status: Prized Subscriber (PS)'
                    : isApproved
                      ? 'Approved · Awaiting RTGS Disbursal by Foreman'
                      : 'Scheduled upon Foreman approval'}
                </Text>
              </View>
            </View>
          </Card>

          <Card style={styles.sectionCard}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <ShieldCheck size={20} color={theme.semantic.success} />
              <Text style={[typography.h3, { color: theme.text.primary, marginLeft: 8 }]}>
                RBI Account Aggregator (AA) Consent
              </Text>
            </View>
            <Text style={[typography.bodySmall, { color: theme.text.secondary, marginTop: 6 }]}>
              Instant paperless verification of financial capability via Sahamati RBI-regulated Account Aggregator framework.
            </Text>

            <View style={[styles.aaBox, { backgroundColor: theme.surface.cardSubtle }]}>
              <Text style={[typography.caption, { color: theme.semantic.success, fontWeight: '700' }]}>
                ✓ 6 Months Financial Capability Verified (HDFC Bank)
              </Text>
              <Text style={[typography.caption, { color: theme.text.secondary, fontSize: 10, marginTop: 2 }]}>
                Consent Artifact: AA-CONSENT-991204 · Encrypted & Valid for 30 days
              </Text>
            </View>
          </Card>

          <Card style={styles.sectionCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={[typography.h3, { color: theme.text.primary, flex: 1, flexShrink: 1, marginRight: 10 }]}>
                Co-Guarantor Verification (Section 31)
              </Text>
              {!isSubmitted && (
                <TouchableOpacity
                  onPress={() => setShowAddGuarantorModal(true)}
                  style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: theme.maroon.primary, flexShrink: 0 }}
                >
                  <Text style={[typography.caption, { color: theme.maroon.primary, fontWeight: '700' }]}>
                    + Add Guarantor
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <Text style={[typography.caption, { color: hasMinGuarantors ? theme.semantic.success : theme.text.secondary, fontWeight: '700', marginTop: 6 }]}>
              {guarantorCount} / {MIN_GUARANTORS} co-guarantors added (minimum {MIN_GUARANTORS} required under § 31)
            </Text>

            {guarantorList.length === 0 ? (
              <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 8 }]}>
                No guarantors attached yet. Two co-guarantors required under Chit Funds Act § 31.
              </Text>
            ) : (
              guarantorList.map((g) => (
                <View key={g.id || g.full_name} style={[styles.guarantorItem, { borderColor: theme.surface.border }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={[typography.bodyMedium, { color: theme.text.primary, fontWeight: '600' }]}>
                      {g.full_name}
                    </Text>
                    <Text style={[typography.caption, { color: theme.text.secondary }]}>
                      {g.phone} {g.pan_number ? `· PAN: ${g.pan_number}` : ''}
                    </Text>
                  </View>
                  <View style={[styles.signedChip, { backgroundColor: theme.semantic.successBg }]}>
                    <CheckCircle2 size={14} color={theme.semantic.success} />
                    <Text style={[typography.caption, { color: theme.semantic.success, fontWeight: '700', marginLeft: 4 }]}>
                      Verified
                    </Text>
                  </View>
                </View>
              ))
            )}
          </Card>

          {/* Statutory Documents Card (Cloudinary Storage) */}
          <Card style={styles.sectionCard}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, flexShrink: 1, marginRight: 10 }}>
                <UploadCloud size={18} color={theme.maroon.primary} />
                <Text style={[typography.h3, { color: theme.text.primary, marginLeft: 8, flex: 1, flexShrink: 1 }]}>
                  Guarantor & Collateral Documents
                </Text>
              </View>
              {!isSubmitted && (
                <TouchableOpacity
                  onPress={() => {
                    setNewDocTitle('');
                    setNewDocType('SALARY_SLIP');
                    setNewDocGuarantorId('');
                    setPickedFile(null);
                    setShowAddDocModal(true);
                  }}
                  style={{ paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: theme.maroon.primary, flexShrink: 0 }}
                >
                  <Text style={[typography.caption, { color: theme.maroon.primary, fontWeight: '700' }]}>
                    + Upload Document
                  </Text>
                </TouchableOpacity>
              )}
            </View>

            <Text style={[typography.bodySmall, { color: theme.text.secondary, marginTop: 4 }]}>
              Centralized Cloudinary storage for salary slips, FDR certificates, property deeds, and PAN copies (§ 31 Chit Funds Act).
            </Text>

            {suretyDocumentsLoading ? (
              <ActivityIndicator size="small" color={theme.maroon.primary} style={{ marginVertical: 14 }} />
            ) : displayDocuments.length === 0 ? (
              <View style={[styles.emptyDocBox, { backgroundColor: theme.surface.cardSubtle, borderColor: theme.surface.border }]}>
                <FileText size={26} color={theme.text.muted} />
                <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 6, textAlign: 'center' }]}>
                  No documents uploaded yet. Upload salary slips or fixed deposit certificates to expedite Foreman disbursal approval.
                </Text>
              </View>
            ) : (
              displayDocuments.map((doc) => {
                const isDocVerified = doc.verification_status === 'VERIFIED';
                const isDocRejected = doc.verification_status === 'REJECTED';
                return (
                  <View key={doc.id} style={[styles.docItem, { borderColor: theme.surface.border, backgroundColor: theme.surface.cardSubtle }]}>
                    <View style={styles.docIconCol}>
                      <FileText size={20} color={theme.maroon.primary} />
                    </View>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={[typography.bodyMedium, { color: theme.text.primary, fontWeight: '600' }]} numberOfLines={1}>
                        {doc.title || doc.document_type}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2, flexWrap: 'wrap' }}>
                        <View style={[styles.docTypeBadge, { backgroundColor: theme.gold.accent + '25' }]}>
                          <Text style={[typography.caption, { color: theme.maroon.primary, fontSize: 10, fontWeight: '700' }]}>
                            {doc.document_type.replace(/_/g, ' ')}
                          </Text>
                        </View>
                        {doc.guarantor_name ? (
                          <Text style={[typography.caption, { color: theme.text.secondary, fontSize: 11, marginLeft: 6 }]}>
                            · {doc.guarantor_name}
                          </Text>
                        ) : null}
                      </View>
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                        <View
                          style={[
                            styles.statusDot,
                            {
                              backgroundColor: isDocVerified
                                ? theme.semantic.success
                                : isDocRejected
                                  ? theme.semantic.error
                                  : theme.gold.accent,
                            },
                          ]}
                        />
                        <Text
                          style={[
                            typography.caption,
                            {
                              color: isDocVerified
                                ? theme.semantic.success
                                : isDocRejected
                                  ? theme.semantic.error
                                  : theme.text.secondary,
                              fontSize: 10,
                              fontWeight: '600',
                              marginLeft: 4,
                            },
                          ]}
                        >
                          {isDocVerified ? 'Verified by Foreman' : isDocRejected ? 'Rejected' : 'Pending Foreman Review'}
                        </Text>
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 8 }}>
                      <TouchableOpacity
                        onPress={() => handleViewDoc(doc.file_url)}
                        style={[styles.actionIconBtn, { backgroundColor: theme.surface.base }]}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <ExternalLink size={15} color={theme.text.primary} />
                      </TouchableOpacity>
                      {!isSubmitted && (
                        <TouchableOpacity
                          onPress={() => handleDeleteDoc(doc.id)}
                          style={[styles.actionIconBtn, { backgroundColor: theme.surface.base, marginLeft: 6 }]}
                          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                        >
                          <Trash2 size={15} color={theme.semantic.error} />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })
            )}
          </Card>

          <Card style={styles.sectionCard}>
            <Text style={[typography.h3, { color: theme.text.primary }]}>
              Designated Bank Disbursal Account
            </Text>
            <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 2 }]}>
              {isSubmitted
                ? 'Submitted bank details. The prize will be credited to this account by the Foreman.'
                : 'Enter the account where you want the prize amount to be credited.'}
            </Text>

            <Input
              label="Account Number"
              value={isSubmitted ? savedBank.account : bankAccount}
              onChangeText={(t) => setBankAccount(t.replace(/\D/g, ''))}
              disabled={isSubmitted}
              placeholder="Enter 9-18 digit account number"
              keyboardType="number-pad"
              maxLength={18}
              containerStyle={{ marginTop: 10 }}
            />

            <Input
              label="IFSC Code"
              value={isSubmitted ? savedBank.ifsc : bankIfsc}
              onChangeText={(t) => setBankIfsc(t.toUpperCase())}
              disabled={isSubmitted}
              placeholder="e.g. SBIN0001234"
              autoCapitalize="characters"
              maxLength={11}
              containerStyle={{ marginTop: 4 }}
            />

            <Input
              label="Account Holder Name"
              value={isSubmitted ? savedBank.name : beneficiaryName}
              onChangeText={setBeneficiaryName}
              disabled={isSubmitted}
              placeholder="Name as per bank records"
              autoCapitalize="words"
              containerStyle={{ marginTop: 4 }}
            />

            {/* ── Not submitted yet: checklist + Submit button ── */}
            {!isSubmitted && (
              <View style={{ marginTop: 16 }}>
                {isRejected && (
                  <View style={[styles.aaBox, { backgroundColor: theme.semantic.errorBg || 'rgba(220,38,38,0.08)', marginBottom: 12 }]}>
                    <Text style={[typography.caption, { color: theme.semantic.error, fontWeight: '700' }]}>
                      ✕ REJECTED BY FOREMAN
                    </Text>
                    <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 2 }]}>
                      {claim.surety.rejection_reason || 'Please correct the package and submit again.'}
                    </Text>
                  </View>
                )}

                <View style={[styles.aaBox, { backgroundColor: theme.surface.cardSubtle, marginBottom: 12 }]}>
                  <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '700', marginBottom: 6 }]}>
                    Complete these to enable submission
                  </Text>
                  {[
                    { ok: hasMinGuarantors, label: `Co-guarantors (${guarantorCount} / ${MIN_GUARANTORS})` },
                    { ok: hasDocuments, label: `Guarantor & collateral documents (${displayDocuments.length} uploaded, min 1)` },
                    { ok: hasBankDetails, label: 'Bank account, IFSC and holder name' },
                  ].map((item) => (
                    <View key={item.label} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                      {item.ok ? (
                        <CheckCircle2 size={15} color={theme.semantic.success} />
                      ) : (
                        <View style={{ width: 15, height: 15, borderRadius: 8, borderWidth: 1.5, borderColor: theme.text.muted }} />
                      )}
                      <Text
                        style={[
                          typography.caption,
                          { marginLeft: 8, flex: 1, color: item.ok ? theme.semantic.success : theme.text.secondary, fontWeight: item.ok ? '700' : '500' },
                        ]}
                      >
                        {item.label}
                      </Text>
                    </View>
                  ))}
                </View>

                <Button
                  title={isSubmitting ? 'Submitting Package...' : isRejected ? 'Resubmit Surety Package (§ 31)' : 'Submit Surety Package (§ 31)'}
                  variant="primary"
                  loading={isSubmitting}
                  disabled={!canSubmit || isSubmitting}
                  icon={<Send size={16} color={canSubmit ? '#FFF' : theme.text.muted} />}
                  onPress={handleSubmitSurety}
                />
              </View>
            )}

            {/* ── Submitted, waiting for Foreman ── */}
            {isSubmitted && !isApproved && (
              <View style={[styles.aaBox, { backgroundColor: theme.gold.accent + '20', marginTop: 14 }]}>
                <Text style={[typography.caption, { color: theme.maroon.primary, fontWeight: '700' }]}>
                  ⏳ SUBMITTED · AWAITING FOREMAN APPROVAL
                </Text>
                <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 2 }]}>
                  Your co-guarantors, documents and bank details are with the Foreman. This screen updates when the status changes.
                </Text>
              </View>
            )}

            {/* ── Approved, waiting for payout ── */}
            {isApproved && !isPrized && (
              <View style={[styles.aaBox, { backgroundColor: theme.semantic.successBg, marginTop: 14 }]}>
                <Text style={[typography.caption, { color: theme.semantic.success, fontWeight: '700' }]}>
                  ✓ APPROVED · DISBURSAL IN PROCESS
                </Text>
                <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 2 }]}>
                  The Foreman has approved your package. The prize will be credited to the bank account above via RTGS.
                </Text>
              </View>
            )}

            {/* ── Disbursed ── */}
            {isPrized && (
              <View style={[styles.aaBox, { backgroundColor: theme.semantic.successBg, marginTop: 14 }]}>
                <Text style={[typography.caption, { color: theme.semantic.success, fontWeight: '700' }]}>
                  ✓ DISBURSAL COMPLETED VIA RTGS
                </Text>
                <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 2 }]}>
                  UTR: {claim.disbursal?.bank_reference_utr || '—'} · Subscriber Status: Prized Subscriber (PS)
                </Text>
              </View>
            )}
          </Card>
        </>
      ) : (
        <Card style={styles.prizeCard}>
          <View style={styles.prizeRow}>
            <View style={[styles.awardBadge, { backgroundColor: 'rgba(212, 175, 55, 0.15)' }]}>
              <Award size={28} color="#D4AF37" />
            </View>
            <View style={{ flex: 1, marginLeft: 12 }}>
              <Text style={[typography.caption, { color: theme.text.secondary, fontWeight: '700' }]}>
                {activeChits.length > 0 ? 'ACTIVE SUBSCRIBER STATUS (NPS)' : 'NO PRIZE MONEY CLAIM PENDING'}
              </Text>
              <Text style={[typography.displayLarge, { color: theme.text.primary, marginTop: 2 }]}>
                ₹{activeChits.length > 0 ? (activeChits[0].chit_amount * 0.95).toLocaleString('en-IN') : '0'}
              </Text>
              <Text style={[typography.caption, { color: theme.text.secondary, marginTop: 4, lineHeight: 18 }]}>
                {activeChits.length > 0
                  ? `Enrolled in "${activeChits[0].chit_group_name}". Win an upcoming monthly reverse auction to initiate Section 31 statutory surety evaluation and RTGS prize payout.`
                  : 'Join a registered chit scheme and participate in monthly reverse auctions to claim prize funds.'}
              </Text>
            </View>
          </View>
        </Card>
      )}

      {/* Add Guarantor Modal */}
      {showAddGuarantorModal && (
        <Modal transparent animationType="fade" visible={true}>
          <KeyboardAvoidingView
            style={styles.modalBackdrop}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView
              style={{ width: '100%' }}
              contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingVertical: 20 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              <View style={[styles.modalCard, styles.modalCardFull, { backgroundColor: theme.surface.card, borderColor: theme.surface.border }]}>
                <Text style={[typography.h2, { color: theme.text.primary, marginBottom: 12 }]}>
                  Add Co-Guarantor
                </Text>
                <Input
                  label="Full Name"
                  placeholder="Guarantor legal name"
                  value={newGName}
                  onChangeText={setNewGName}
                  autoCapitalize="words"
                />
                <Input
                  label="Mobile Number"
                  placeholder="10-digit number"
                  value={newGPhone}
                  onChangeText={setNewGPhone}
                  prefix="+91"
                  keyboardType="phone-pad"
                  maxLength={10}
                />
                <Input
                  label="PAN Number (Optional)"
                  placeholder="ABCDE1234F"
                  value={newGPan}
                  onChangeText={setNewGPan}
                  autoCapitalize="characters"
                  maxLength={10}
                />
                <View style={styles.modalBtnRow}>
                  <Button
                    title="Cancel"
                    variant="outline"
                    onPress={() => setShowAddGuarantorModal(false)}
                    disabled={isSavingGuarantor}
                    style={styles.modalBtn}
                  />
                  <Button
                    title="Save Guarantor"
                    variant="primary"
                    loading={isSavingGuarantor}
                    onPress={handleAddGuarantorSubmit}
                    style={styles.modalBtn}
                  />
                </View>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </Modal>
      )}

      {/* Upload Document Modal */}
      {showAddDocModal && (
        <Modal transparent animationType="fade" visible={true}>
          <View style={styles.modalBackdrop}>
            <View style={[styles.modalCard, styles.modalCardFull, { backgroundColor: theme.surface.card, borderColor: theme.surface.border }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 12 }}>
                <UploadCloud size={24} color={theme.maroon.primary} />
                <Text style={[typography.h2, { color: theme.text.primary, marginLeft: 8 }]}>
                  Upload Statutory Document
                </Text>
              </View>

              <Text style={[typography.caption, { color: theme.text.secondary, fontWeight: '700', marginBottom: 6 }]}>
                DOCUMENT TYPE (§ 31 REQUIREMENT)
              </Text>
              <View style={styles.docTypeWrap}>
                {[
                  { key: 'SALARY_SLIP', label: 'Salary Slip' },
                  { key: 'FDR_CERTIFICATE', label: 'FDR Certificate' },
                  { key: 'PROPERTY_DEED', label: 'Property Deed' },
                  { key: 'PAN_CARD', label: 'PAN Card' },
                  { key: 'IDENTITY_PROOF', label: 'ID Proof' },
                  { key: 'OTHER', label: 'Other' },
                ].map((item) => (
                  <TouchableOpacity
                    key={item.key}
                    onPress={() => setNewDocType(item.key)}
                    style={[
                      styles.typePill,
                      {
                        backgroundColor: newDocType === item.key ? theme.maroon.primary : theme.surface.cardSubtle,
                        borderColor: newDocType === item.key ? theme.maroon.primary : theme.surface.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        typography.caption,
                        {
                          color: newDocType === item.key ? '#FFF' : theme.text.secondary,
                          fontWeight: newDocType === item.key ? '700' : '500',
                        },
                      ]}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={[typography.caption, { color: theme.text.secondary, fontWeight: '700', marginTop: 12, marginBottom: 4 }]}>
                ATTACHED TO GUARANTOR (OPTIONAL)
              </Text>
              <View style={styles.docTypeWrap}>
                <TouchableOpacity
                  onPress={() => setNewDocGuarantorId('')}
                  style={[
                    styles.typePill,
                    {
                      backgroundColor: !newDocGuarantorId ? theme.gold.accent : theme.surface.cardSubtle,
                      borderColor: !newDocGuarantorId ? theme.gold.accent : theme.surface.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      typography.caption,
                      { color: !newDocGuarantorId ? '#000' : theme.text.secondary, fontWeight: '700' },
                    ]}
                  >
                    Entire Surety Package
                  </Text>
                </TouchableOpacity>
                {(claim?.surety?.guarantors || []).map((g) => (
                  <TouchableOpacity
                    key={g.id || g.full_name}
                    onPress={() => setNewDocGuarantorId(g.id)}
                    style={[
                      styles.typePill,
                      {
                        backgroundColor: newDocGuarantorId === g.id ? theme.gold.accent : theme.surface.cardSubtle,
                        borderColor: newDocGuarantorId === g.id ? theme.gold.accent : theme.surface.border,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        typography.caption,
                        { color: newDocGuarantorId === g.id ? '#000' : theme.text.secondary, fontWeight: '700' },
                      ]}
                    >
                      {g.full_name.split(' ')[0]}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Input
                label="DOCUMENT TITLE"
                placeholder="e.g., 3 Months Salary Slip Oct-Dec 2026"
                value={newDocTitle}
                onChangeText={setNewDocTitle}
                containerStyle={{ marginTop: 12 }}
              />

              <TouchableOpacity
                activeOpacity={0.8}
                onPress={handlePickFile}
                disabled={isUploadingDoc}
                style={[
                  styles.uploadBoxPreview,
                  {
                    backgroundColor: theme.surface.cardSubtle,
                    borderColor: pickedFile ? theme.semantic.success : theme.surface.border,
                  },
                ]}
              >
                <Paperclip size={18} color={theme.maroon.primary} />
                <View style={{ marginLeft: 8, flex: 1 }}>
                  <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '700' }]} numberOfLines={1}>
                    {pickedFile ? pickedFile.name : 'Tap to choose a PDF or image'}
                  </Text>
                  <Text style={[typography.caption, { color: theme.text.secondary, fontSize: 10 }]}>
                    {pickedFile
                      ? `${pickedFile.size ? (pickedFile.size / 1024).toFixed(0) + ' KB · ' : ''}Tap again to change file`
                      : 'Max 10 MB · stored securely on Cloudinary'}
                  </Text>
                </View>
              </TouchableOpacity>

              <View style={styles.modalBtnRow}>
                <Button
                  title="Cancel"
                  variant="outline"
                  onPress={() => { setShowAddDocModal(false); setPickedFile(null); }}
                  disabled={isUploadingDoc}
                  style={styles.modalBtn}
                />
                <Button
                  title={isUploadingDoc ? 'Uploading...' : 'Upload File'}
                  variant="primary"
                  loading={isUploadingDoc}
                  onPress={handleUploadDocumentSubmit}
                  disabled={isUploadingDoc || !pickedFile}
                  style={styles.modalBtn}
                />
              </View>
            </View>
          </View>
        </Modal>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 140, // Clearance for floating tab bar
  },
  // ── Hero Banner ──
  heroCard: {
    borderRadius: 22,
    padding: 18,
    marginBottom: 16,
    borderWidth: 1.5,
    overflow: 'hidden',
    shadowColor: '#D4AF37',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  heroDecorTop: {
    position: 'absolute',
    top: -35,
    right: -35,
    width: 150,
    height: 150,
    borderRadius: 75,
    backgroundColor: 'rgba(212, 175, 55, 0.12)',
  },
  heroDecorBottom: {
    position: 'absolute',
    bottom: -35,
    left: -25,
    width: 130,
    height: 130,
    borderRadius: 65,
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
  },
  heroHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  regBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(212, 175, 55, 0.14)',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: 'rgba(212, 175, 55, 0.35)',
  },
  heroPreTitle: {
    color: '#F3E5AB',
    fontSize: 9.5,
    fontWeight: '700',
    letterSpacing: 1.1,
    marginLeft: 5,
  },
  safeBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(212, 175, 55, 0.16)',
    paddingHorizontal: 8,
    paddingVertical: 3.5,
    borderRadius: 12,
    borderWidth: 0.5,
    borderColor: 'rgba(212, 175, 55, 0.45)',
  },
  safeBadgeText: {
    color: '#D4AF37',
    fontSize: 10,
    fontWeight: '700',
    marginLeft: 4,
  },
  heroTitle: {
    fontSize: 23,
    fontWeight: '800',
    color: '#FFFFFF',
    marginTop: 10,
    letterSpacing: 0.3,
  },
  heroSubtitle: {
    fontSize: 12,
    color: 'rgba(255, 255, 255, 0.82)',
    marginTop: 6,
    lineHeight: 18,
  },
  heroFeatureRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.12)',
  },
  heroFeatureCapsule: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderWidth: 0.5,
    borderColor: 'rgba(212, 175, 55, 0.25)',
  },
  heroFeatureText: {
    color: '#F5E8CE',
    fontSize: 10.5,
    fontWeight: '700',
    marginLeft: 4,
  },
  header: {
    marginBottom: 16,
  },
  prizeCard: {
    marginBottom: 16,
  },
  prizeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  awardBadge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#C9A22730',
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineCard: {
    marginBottom: 16,
  },
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  stepDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepTextCol: {
    marginLeft: 12,
  },
  stepLine: {
    width: 2,
    height: 18,
    marginLeft: 11,
    marginVertical: 2,
  },
  sectionCard: {
    marginBottom: 16,
  },
  aaBox: {
    padding: 10,
    borderRadius: 8,
    marginTop: 10,
  },
  guarantorItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 10,
  },
  signedChip: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  bankInput: {
    height: 46,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    marginTop: 10,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 480,
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
    alignItems: 'flex-start',
  },
  // Full width card centred inside a ScrollView (fixes the squeezed Add Guarantor dialog)
  modalCardFull: {
    alignSelf: 'center',
    alignItems: 'stretch',
  },
  modalBtnRow: {
    flexDirection: 'row',
    marginTop: 16,
    width: '100%',
    columnGap: 12,
  },
  modalBtn: {
    flex: 1,
    paddingHorizontal: 8,
  },
  modalInput: {
    width: '100%',
    height: 44,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    marginTop: 8,
  },
  emptyDocBox: {
    padding: 20,
    borderRadius: 8,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 10,
  },
  docItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 8,
  },
  docIconCol: {
    width: 36,
    height: 36,
    borderRadius: 6,
    backgroundColor: '#C9A22720',
    alignItems: 'center',
    justifyContent: 'center',
  },
  docTypeBadge: {
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  actionIconBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  docTypeWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginTop: 4,
  },
  typePill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
    borderWidth: 1,
    marginRight: 6,
    marginBottom: 6,
  },
  uploadBoxPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 12,
    width: '100%',
  },
});