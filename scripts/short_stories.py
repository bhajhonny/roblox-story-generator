"""Original ~31s dilemma shorts (hindi_short / english_short).

Formula (concepts only, all lines original): open mid-dilemma in the
first line, 7 short lines of 8-12 words, every line ends on a hook,
twist in line 6, comment question in line 7. No paid APIs; rendered by
the existing Remotion + edge-tts pipeline on GitHub Actions.
"""

# Staging per line index: (location, camera, hussAction, hussExpression,
# otherVariant, otherAction, otherExpression, otherSide, crowd)
STAGING = [
    ("street", "close", "shock", "scared", "ben", "idle", "normal", 1, True),
    ("street", "medium", "walk", "determined", "girl", "idle", "normal", -1, True),
    ("classroom", "medium", "scared", "scared", "teacher", "shock", "scared", 1, True),
    ("park", "medium", "think", "determined", "ben", "point", "determined", 1, False),
    ("basketball", "wide", "run", "happy", "bully", "shock", "scared", 1, True),
    ("street", "close", "shock", "happy", "mom", "idle", "normal", -1, True),
    ("street", "medium", "idle", "happy", "ben", "idle", "happy", 1, True),
]

SHORT_STORIES = {
    "short-excluded": {
        "title_hi": "सबको पार्टी में बुलाया, सिर्फ मुझे नहीं! 😢",
        "title_en": "Everyone Got Invited Except Me! 😢",
        "hi": [
            "पूरी क्लास को पार्टी का कार्ड मिला, सिर्फ मुझे नहीं मिला!",
            "बेन बोला, शायद तेरा कार्ड कहीं रास्ते में खो गया होगा?",
            "मैंने हर बैग, हर जेब, पूरी क्लास अच्छे से खोज डाली!",
            "तभी टीचर बोलीं, हस, तुम्हारा नाम सूची में सबसे पहले है!",
            "फिर कार्ड कहाँ गया, और किसने उसे मुझसे छिपाकर रखा था?",
            "बिल्ली मेरे बैग से कार्ड निकालकर मुस्कुराती हुई भाग गई थी!",
            "तुम्हारे साथ ऐसा हुआ तो तुम पहले किसे बताओगे, दोस्तों?",
        ],
        "en": [
            "Everyone in class got a party card, except only me!",
            "Ben said, maybe your card got lost somewhere on the way?",
            "I searched every bag, every pocket, the whole classroom twice!",
            "Then teacher said, Huss, your name is first on the list!",
            "So where did my card go, and who hid it away?",
            "My cat pulled the card from my bag and ran away!",
            "If this happened to you, who would you tell first, friends?",
        ],
    },
    "short-cheater": {
        "title_hi": "नकल करने वाला जीता, मेहनत वाला हारा? 📚",
        "title_en": "The Cheater Won And I Lost? 📚",
        "hi": [
            "मैंने पूरी रात पढ़ाई की, फिर भी नंबर कम आए मेरे!",
            "पास वाला बिना पढ़े पूरे नंबर लेकर मुस्कुरा रहा था आज!",
            "टीचर बोलीं, वाह, तुमने तो सबसे अच्छा पेपर लिखा है बेटा!",
            "लेकिन उसकी कॉपी में मेरा नाम साफ साफ लिखा हुआ था!",
            "क्या टीचर सच देखेंगी, या नकल वाला ही जीत जाएगा आज?",
            "टीचर ने दोनों कॉपियाँ मिलाईं और असली मेहनत पहचान ली तुरंत!",
            "तुम्हारी मेहनत कोई चुराए तो तुम क्या करोगे, बताओ दोस्तों?",
        ],
        "en": [
            "I studied all night long, yet my marks stayed low!",
            "The boy beside me scored full marks without studying anything!",
            "Teacher said, wow, you wrote the best paper in class!",
            "But his copy clearly had my name written on it!",
            "Will teacher see the truth, or will cheating win today?",
            "Teacher matched both copies and recognised my real hard work!",
            "If someone stole your hard work, what would you do?",
        ],
    },
    "short-free-coins": {
        "title_hi": "फ्री कॉइन का लालच, फिर सारा खेल ख़त्म! 🎮",
        "title_en": "Free Coins Trap Almost Took Everything! 🎮",
        "hi": [
            "एक अजनबी बोला, फ्री कॉइन चाहिए तो पासवर्ड बता दो मुझे!",
            "मेरे सारे दोस्त कॉइन के लालच में फोन उठाने लगे तुरंत!",
            "बेन बोला, रुको, मुफ्त चीज़ के पीछे हमेशा चाल होती है!",
            "मैंने पासवर्ड नहीं दिया, लेकिन दोस्त बटन दबाने ही वाले थे!",
            "क्या मैं समय पर सबको रोक पाऊँगा, या खेल ख़त्म होगा?",
            "वह अजनबी भाग गया, क्योंकि हमने मिलकर टीचर को बुला लिया!",
            "तुम्हें कोई फ्री चीज़ दे तो तुम क्या करोगे, दोस्तों?",
        ],
        "en": [
            "A stranger said, want free coins, just tell me password!",
            "All my friends grabbed their phones, tempted by free coins!",
            "Ben said, wait, free things always hide a sneaky trick!",
            "I refused my password, but friends almost pressed the button!",
            "Can I stop everyone in time, or lose the game?",
            "The stranger ran away because we called teacher together quickly!",
            "If someone offers you free things, what will you do?",
        ],
    },
    "short-unfair-rule": {
        "title_hi": "सिर्फ मेरे लिए अलग नियम क्यों बनाया? ⚖️",
        "title_en": "Why Is There A Different Rule For Me? ⚖️",
        "hi": [
            "सब खेल सकते थे, लेकिन सिर्फ मुझे बाहर बैठा दिया गया!",
            "बड़ा लड़का बोला, नया नियम है, हस आज नहीं खेलेगा!",
            "मैंने पूछा, यह नियम सिर्फ मेरे लिए ही क्यों बनाया?",
            "बेन बोला, नियम सबके लिए बराबर होना चाहिए, यही न्याय है!",
            "क्या बाकी दोस्त मेरे साथ खड़े होंगे, या चुप रहेंगे?",
            "सब दोस्त बाहर आ गए, और खेल सबके साथ शुरू हुआ!",
            "तुम्हारे साथ अन्याय हो तो तुम आवाज़ उठाओगे या चुप रहोगे?",
        ],
        "en": [
            "Everyone could play, but only I was made to sit out!",
            "The big boy said, new rule, Huss cannot play today!",
            "I asked, why was this rule made only for me?",
            "Ben said, rules must be equal for everyone, that is fair!",
            "Will my friends stand with me, or stay silent today?",
            "All friends walked out together, and game started with everyone!",
            "If treated unfairly, would you speak up or stay quiet?",
        ],
    },
    "short-fake-friend": {
        "title_hi": "दोस्त ने मेरा राज़ सबको बता दिया! 🤐",
        "title_en": "My Friend Told Everyone My Secret! 🤐",
        "hi": [
            "मैंने दोस्त को एक राज़ बताया, उसने पूरे स्कूल को बताया!",
            "सब मुझे देखकर हँस रहे थे, मैं अकेला खड़ा रह गया!",
            "बेन बोला, सच्चा दोस्त राज़ कभी किसी को नहीं बताता है!",
            "मैंने दोस्त से पूछा, तुमने मेरा भरोसा क्यों तोड़ा आज?",
            "क्या वह माफ़ी मांगेगा, या दोस्ती यहीं ख़त्म हो जाएगी हमारी?",
            "उसने सबके सामने माफ़ी मांगी और कहा, गलती मेरी थी!",
            "तुम ऐसे दोस्त को माफ़ करोगे या नहीं, बताओ मुझे दोस्तों?",
        ],
        "en": [
            "I told my friend one secret, he told whole school!",
            "Everyone laughed looking at me, I stood completely alone there!",
            "Ben said, a true friend never shares your secret ever!",
            "I asked my friend, why did you break my trust?",
            "Will he say sorry, or will our friendship end today?",
            "He apologised before everyone and admitted his mistake was his!",
            "Would you forgive such a friend, tell me honestly, friends?",
        ],
    },
    "short-last-seat": {
        "title_hi": "आख़िरी सीट के लिए दो दोस्त लड़ पड़े! 🪑",
        "title_en": "Two Friends Fought For The Last Seat! 🪑",
        "hi": [
            "बस में सिर्फ एक सीट बची थी, हम दो दोस्त थे!",
            "बेन बोला, तू बैठ जा, मैं खड़ा रह लूँगा आराम से!",
            "मैंने कहा, नहीं, तू थका है, सीट तेरी ही है!",
            "तभी एक दादी बस में चढ़ीं, हम दोनों चुप हो गए!",
            "अब सीट किसे मिलेगी, मुझे, बेन को, या दादी को?",
            "हम दोनों खड़े हो गए और दादी मुस्कुराकर बैठ गईं वहाँ!",
            "तुम आख़िरी सीट किसे दोगे, दोस्त को या दादी को?",
        ],
        "en": [
            "Only one seat remained in bus, and we were two friends!",
            "Ben said, you sit down, I will stand quite comfortably!",
            "I said, no, you are tired, this seat is yours!",
            "Then a grandmother climbed aboard, and we both went silent!",
            "Now who gets seat, me, Ben, or the grandmother today?",
            "We both stood up together, and grandmother sat down smiling!",
            "Who would you give last seat, friend or grandmother, friends?",
        ],
    },
}

SHORT_TOPICS = tuple(SHORT_STORIES)


def validate_short_stories(stories=SHORT_STORIES):
    """Raise ValueError unless every script follows the short formula."""
    if len(stories) < 6:
        raise ValueError("need at least 6 short dilemma themes")
    for topic, story in stories.items():
        for lang in ("hi", "en"):
            lines = story[lang]
            if len(lines) != 7:
                raise ValueError(f"{topic}/{lang}: need 7 lines")
            for i, line in enumerate(lines):
                words = len(line.replace("?", " ").replace("!", " ")
                            .replace(",", " ").split())
                if not 8 <= words <= 12:
                    raise ValueError(
                        f"{topic}/{lang} line {i + 1}: {words} words "
                        f"(need 8-12): {line}")
            if "?" not in lines[-1]:
                raise ValueError(f"{topic}/{lang}: last line must ask")
    return True


validate_short_stories()
