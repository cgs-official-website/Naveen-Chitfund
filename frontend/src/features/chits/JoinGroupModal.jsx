import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Modal } from 'react-native';
import { Coins, X, CheckCircle } from 'lucide-react-native';
import { useTheme } from '../../core/theme/ThemeProvider';
import { Button } from '../../core/components/Button';
import { Alert } from '../../core/components/CustomAlertModal';
import { useAppStore } from '../../store/useAppStore';

/**
 * Shared "Confirm Join" card used by Home and Explore.
 * Pass the group to join; call onClose() to dismiss.
 */
export const JoinGroupModal = ({ group, onClose }) => {
    const { theme, typography } = useTheme();
    const { joinChitGroup } = useAppStore();
    const [loading, setLoading] = useState(false);
    const [joined, setJoined] = useState(false);

    if (!group) return null;

    const chitAmount = Number(group.chit_amount || 0);
    const monthly = Number(
        group.installment_amount ||
        (group.duration_months ? Math.round(chitAmount / group.duration_months) : 0)
    );

    const handleConfirm = async () => {
        setLoading(true);
        const res = await joinChitGroup(group);
        setLoading(false);
        if (res.success) {
            setJoined(true);
            setTimeout(() => {
                setJoined(false);
                onClose();
            }, 1200);
        } else {
            onClose();
            Alert.alert('Unable to Join', res.error || 'Failed to join chit group. Please check your KYC status.');
        }
    };

    return (
        <Modal transparent animationType="fade" visible onRequestClose={onClose}>
            <View style={styles.backdrop}>
                <View style={[styles.card, { backgroundColor: theme.surface.card, borderColor: theme.surface.border }]}>
                    {joined ? (
                        <View style={styles.success}>
                            <CheckCircle size={54} color={theme.semantic.success} />
                            <Text style={[typography.h2, { color: theme.text.primary, marginTop: 14 }]}>
                                Group Joined!
                            </Text>
                            <Text style={[typography.bodyMedium, { color: theme.text.secondary, textAlign: 'center', marginTop: 6 }]}>
                                You have officially joined {group.name}. Your installment schedule is generated.
                            </Text>
                        </View>
                    ) : (
                        <>
                            <View style={styles.header}>
                                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                                    <Coins size={18} color={theme.gold.accent} />
                                    <Text style={[typography.h2, { color: theme.text.primary, marginLeft: 8 }]}>
                                        Confirm Join
                                    </Text>
                                </View>
                                <TouchableOpacity onPress={onClose} disabled={loading}>
                                    <X size={20} color={theme.text.muted} />
                                </TouchableOpacity>
                            </View>

                            <Text style={[typography.bodyMedium, { color: theme.text.secondary, marginTop: 6 }]}>
                                {group.name}
                            </Text>

                            <View style={[styles.summary, { backgroundColor: theme.surface.cardSubtle, borderColor: theme.surface.border }]}>
                                <View style={styles.row}>
                                    <Text style={[typography.caption, { color: theme.text.secondary }]}>Chit Value:</Text>
                                    <Text style={[typography.numericMedium, { color: theme.text.primary, fontWeight: '700' }]}>
                                        ₹{chitAmount.toLocaleString('en-IN')}
                                    </Text>
                                </View>
                                <View style={styles.row}>
                                    <Text style={[typography.caption, { color: theme.text.secondary }]}>Monthly Due:</Text>
                                    <Text style={[typography.numericMedium, { color: theme.maroon.primary, fontWeight: '700' }]}>
                                        ₹{monthly.toLocaleString('en-IN')}
                                    </Text>
                                </View>
                                <View style={styles.row}>
                                    <Text style={[typography.caption, { color: theme.text.secondary }]}>Tenure:</Text>
                                    <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '600' }]}>
                                        {group.duration_months} Months
                                    </Text>
                                </View>
                                {group.registrar_state_code ? (
                                    <View style={styles.row}>
                                        <Text style={[typography.caption, { color: theme.text.secondary }]}>Registrar State:</Text>
                                        <Text style={[typography.caption, { color: theme.text.primary, fontWeight: '600' }]}>
                                            {group.registrar_state_code}
                                        </Text>
                                    </View>
                                ) : null}
                            </View>

                            <Text style={[typography.caption, { color: theme.text.muted, marginVertical: 14, lineHeight: 17 }]}>
                                By joining, you agree to the Chit Agreement filed with the Registrar under Section 6 of the Chit Funds Act 1982.
                            </Text>

                            <Button title="Confirm & Join Group" variant="primary" loading={loading} onPress={handleConfirm} />
                        </>
                    )}
                </View>
            </View>
        </Modal>
    );
};

const styles = StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', alignItems: 'center', padding: 20 },
    card: {
        width: '100%', maxWidth: 440, borderRadius: 20, padding: 20, borderWidth: 1,
        shadowColor: '#000000', shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.3, shadowRadius: 12, elevation: 10,
    },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    summary: { borderRadius: 12, padding: 14, marginTop: 14, gap: 10, borderWidth: 1 },
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    success: { alignItems: 'center', padding: 24 },
});
